package news

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"math"
	"net/http"
	"strings"
	"time"
)

type aiReservation struct {
	id, job, phase, model, outcome, proof, resolution string
	reserved, cost                                    float64
	input, output                                     int64
	committed                                         bool
	resolvedAt                                        *time.Time
}

const aiReservationColumns = `id,coalesce(job_id,''),coalesce(phase,''),coalesce(model,''),coalesce(outcome,''),coalesce(resolution_proof,''),coalesce(resolution_outcome,''),reserved,cost,input_tokens,output_tokens,committed,resolved_at`

func readAIReservation(row pgx.Row) (aiReservation, error) {
	var r aiReservation
	err := row.Scan(&r.id, &r.job, &r.phase, &r.model, &r.outcome, &r.proof, &r.resolution, &r.reserved, &r.cost, &r.input, &r.output, &r.committed, &r.resolvedAt)
	return r, err
}
func aiByID(t *Tx, ctx context.Context, id string) (aiReservation, error) {
	v, err := readAIReservation(t.QueryRow(ctx, "SELECT "+aiReservationColumns+" FROM creata_ai_reservations WHERE id=$1 FOR UPDATE", id))
	if errors.Is(err, pgx.ErrNoRows) {
		return v, errStatus(404, "Reservation not found")
	}
	return v, err
}
func aiUnresolved(t *Tx, ctx context.Context, job string) (string, error) {
	var id string
	err := t.QueryRow(ctx, `SELECT id FROM creata_ai_reservations WHERE job_id=$1 AND NOT committed AND outcome IN ('handoff_started','unknown') ORDER BY created_at,id LIMIT 1`, job).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return id, err
}
func aiJobPhase(job Doc, phase string) bool {
	switch str(job["kind"]) {
	case "classify":
		return phase == "classification"
	case "draft", "rework":
		return has([]string{"research", "draft", "review"}, phase)
	case articleTranslationJob:
		return phase == articleTranslationPhase
	}
	return false
}
func ownedAIJob(t *Tx, ctx context.Context, jobID, phase, lease string) (Doc, error) {
	job, err := t.Get(ctx, "job", jobID)
	if missingPublication(err) {
		return nil, errStatus(400, "AI job does not exist")
	}
	if err != nil {
		return nil, err
	}
	if !aiJobPhase(job, phase) {
		return nil, errStatus(400, "AI phase is invalid for this job")
	}
	if str(object(object(job["checkpoints"])[phase])["status"]) == "succeeded" {
		return nil, errStatus(409, "AI phase already completed")
	}
	if str(job["status"]) != "running" || lease == "" || str(job["leaseToken"]) != lease || !parseTime(job["leaseUntil"]).After(time.Now()) {
		return nil, errStatus(409, "AI job lease is no longer owned")
	}
	return job, nil
}
func markAIBlocked(job Doc, reservation string) {
	job["status"] = "failed"
	job["errorClass"] = "unknown_after_handoff"
	job["error"] = "Paid AI handoff requires reconciliation"
	job["requiresAIReconciliation"] = true
	job["aiReservationId"] = reservation
	job["finishedAt"] = now()
	job["updatedAt"] = now()
	delete(job, "retryAt")
}
func exactAIUsage(input Doc, costKey string, require bool) (float64, int64, int64, error) {
	cost := number(input[costKey])
	a, b := number(input["inputTokens"]), number(input["outputTokens"])
	valid := func(key string) bool {
		value, exists := input[key]
		if !exists {
			return !require
		}
		_, ok := value.(float64)
		return ok
	}
	if !valid(costKey) || !valid("inputTokens") || !valid("outputTokens") || cost < 0 || a < 0 || b < 0 || a != math.Trunc(a) || b != math.Trunc(b) || a > 9e15 || b > 9e15 {
		return 0, 0, 0, errStatus(400, "Invalid actual AI usage")
	}
	return cost, int64(a), int64(b), nil
}

func (s *Server) reserveAI(w http.ResponseWriter, r *http.Request) error {
	if err := s.service(r, "worker"); err != nil {
		return err
	}
	input, err := decode(r)
	if err != nil {
		return err
	}
	cost := number(input["estimatedCostUsd"])
	requestID := str(input["requestId"])
	job, phase, model := str(input["jobId"]), str(input["phase"]), str(input["model"])
	_, hasJob := input["jobId"]
	_, hasPhase := input["phase"]
	_, hasModel := input["model"]
	contextual := hasJob || hasPhase || hasModel
	if s.Config.p0Release() && !contextual {
		return errStatus(409, "P0 requires job-scoped AI accounting")
	}
	if requestID == "" || len(requestID) > 200 || cost <= 0 {
		return errStatus(400, "Request identifier and positive cost are required")
	}
	if contextual && (strings.TrimSpace(job) == "" || strings.TrimSpace(phase) == "" || strings.TrimSpace(model) == "" || len(job) > 100 || len(phase) > 80 || len(model) > 200) {
		return errStatus(400, "Job, phase and model attribution required")
	}
	var out aiReservation
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		ctx := r.Context()
		old, err := readAIReservation(t.QueryRow(ctx, "SELECT "+aiReservationColumns+" FROM creata_ai_reservations WHERE request_id=$1", requestID))
		if err == nil {
			if (contextual || old.job != "") && (old.job != job || old.phase != phase || old.model != model || old.reserved != cost) {
				return errStatus(409, "AI reservation replay attribution conflicts")
			}
			out = old
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if contextual {
			j, err := ownedAIJob(t, ctx, job, phase, str(input["leaseToken"]))
			if err != nil {
				return err
			}
			if boolean(j["requiresAIReconciliation"]) {
				return errStatus(409, "AI job requires reconciliation")
			}
			unresolved, err := aiUnresolved(t, ctx, job)
			if err != nil {
				return err
			}
			if unresolved != "" {
				return errStatus(409, "Unresolved paid AI handoff")
			}
		}
		settings, err := t.Get(ctx, "settings", "settings")
		if err != nil {
			return err
		}
		ai := object(settings["ai"])
		key, _ := s.unseal(str(settings["_apiKeyEncrypted"]))
		if str(ai["endpoint"]) == "" || str(ai["model"]) == "" || key == "" || number(ai["dailyBudgetUsd"]) <= 0 || number(ai["inputPricePerMillion"]) <= 0 || number(ai["outputPricePerMillion"]) <= 0 {
			return errStatus(503, "AI is not configured")
		}
		if contextual && str(ai["model"]) != model {
			return errStatus(409, "AI model configuration changed before reservation")
		}
		var spent float64
		if err = t.QueryRow(ctx, "SELECT COALESCE(sum(CASE WHEN committed THEN cost ELSE reserved END),0) FROM creata_ai_reservations WHERE day=CURRENT_DATE").Scan(&spent); err != nil {
			return err
		}
		if spent+cost > number(ai["dailyBudgetUsd"]) {
			return errStatus(429, "Daily AI budget exhausted")
		}
		out = aiReservation{id: id(), job: job, phase: phase, model: model, reserved: cost}
		if contextual {
			out.outcome = "reserved"
			_, err = t.Exec(ctx, "INSERT INTO creata_ai_reservations(id,request_id,reserved,job_id,phase,model,outcome) VALUES($1,$2,$3,$4,$5,$6,'reserved')", out.id, requestID, cost, job, phase, model)
		} else {
			_, err = t.Exec(ctx, "INSERT INTO creata_ai_reservations(id,request_id,reserved) VALUES($1,$2,$3)", out.id, requestID, cost)
		}
		return err
	})
	if err != nil {
		return err
	}
	respond(w, 200, Doc{"reservationId": out.id, "handoffRequired": out.job != "", "outcome": out.outcome})
	return nil
}
func reservationState(v aiReservation) Doc {
	result := Doc{"reservationId": v.id, "jobId": v.job, "phase": v.phase, "model": v.model, "estimatedCostUsd": v.reserved, "outcome": v.outcome, "authorized": false, "committed": v.committed}
	if v.committed {
		result["costUsd"] = v.cost
		result["inputTokens"] = v.input
		result["outputTokens"] = v.output
	}
	if v.resolvedAt != nil {
		result["resolvedAt"] = v.resolvedAt.UTC().Format(time.RFC3339Nano)
	}
	return result
}
func (s *Server) aiRequestLookup(w http.ResponseWriter, r *http.Request) error {
	if err := s.service(r, "worker"); err != nil {
		return err
	}
	v, err := readAIReservation(s.Store.Pool.QueryRow(r.Context(), "SELECT "+aiReservationColumns+" FROM creata_ai_reservations WHERE request_id=$1", r.PathValue("id")))
	if errors.Is(err, pgx.ErrNoRows) {
		return errStatus(404, "Reservation not found")
	}
	if err != nil {
		return err
	}
	if v.job == "" {
		return errStatus(404, "Contextual reservation not found")
	}
	respond(w, 200, reservationState(v))
	return nil
}
func (s *Server) aiHandoff(w http.ResponseWriter, r *http.Request) error {
	if err := s.service(r, "worker"); err != nil {
		return err
	}
	ctx := r.Context()
	var input Doc
	if r.Method != "GET" {
		var err error
		input, err = decode(r)
		if err != nil {
			return err
		}
	}
	var result Doc
	err := s.Store.Write(ctx, func(t *Tx) error {
		v, err := aiByID(t, ctx, r.PathValue("id"))
		if err != nil {
			return err
		}
		if v.job == "" {
			return errStatus(409, "Legacy reservation has no handoff protocol")
		}
		result = reservationState(v)
		action := r.PathValue("action")
		if r.Method == "GET" {
			if action != "status" {
				return errStatus(400, "Unknown AI accounting action")
			}
			return nil
		}
		if str(input["jobId"]) != v.job || str(input["phase"]) != v.phase {
			return errStatus(409, "AI reservation context conflicts")
		}
		switch action {
		case "handoff":
			if _, err = ownedAIJob(t, ctx, v.job, v.phase, str(input["leaseToken"])); err != nil {
				return err
			}
			if v.outcome != "reserved" || v.committed {
				return nil
			} // replay never grants another spend
			unresolved, err := aiUnresolved(t, ctx, v.job)
			if err != nil {
				return err
			}
			if unresolved != "" {
				return errStatus(409, "Another paid AI handoff is unresolved")
			}
			var sameDay bool
			if err = t.QueryRow(ctx, "SELECT day=CURRENT_DATE FROM creata_ai_reservations WHERE id=$1", v.id).Scan(&sameDay); err != nil {
				return err
			}
			settings, err := t.Get(ctx, "settings", "settings")
			if err != nil {
				return err
			}
			ai := object(settings["ai"])
			if str(ai["model"]) != v.model {
				return errStatus(409, "AI model changed before handoff")
			}
			var spent float64
			if err = t.QueryRow(ctx, "SELECT COALESCE(sum(CASE WHEN committed THEN cost ELSE reserved END),0) FROM creata_ai_reservations WHERE day=CURRENT_DATE").Scan(&spent); err != nil {
				return err
			}
			if !sameDay {
				spent += v.reserved
			}
			if spent > number(ai["dailyBudgetUsd"]) {
				return errStatus(429, "Daily AI budget exhausted at handoff")
			}
			_, err = t.Exec(ctx, "UPDATE creata_ai_reservations SET outcome='handoff_started',handoff_started_at=now(),day=CURRENT_DATE WHERE id=$1", v.id)
			if err == nil {
				result["authorized"] = true
				result["outcome"] = "handoff_started"
			}
			return err
		case "unknown":
			if v.committed {
				return nil
			}
			if !has([]string{"handoff_started", "unknown"}, v.outcome) {
				return errStatus(409, "No paid AI handoff to reconcile")
			}
			_, err = t.Exec(ctx, "UPDATE creata_ai_reservations SET outcome='unknown' WHERE id=$1", v.id)
			result["outcome"] = "unknown"
			return err
		case "abandon":
			// Only a reservation that never authorized any provider call can be
			// released without operator evidence.
			if v.outcome != "reserved" || v.committed {
				return errStatus(409, "A handed-off reservation cannot be abandoned")
			}
			if _, err = ownedAIJob(t, ctx, v.job, v.phase, str(input["leaseToken"])); err != nil {
				return err
			}
			_, err = t.Exec(ctx, "UPDATE creata_ai_reservations SET outcome='known_rejected',committed=true,committed_at=now(),cost=0 WHERE id=$1", v.id)
			result["outcome"] = "known_rejected"
			result["committed"] = true
			return err
		default:
			return errStatus(400, "Unknown AI accounting action")
		}
	})
	if err != nil {
		return err
	}
	respond(w, 200, result)
	return nil
}
func (s *Server) commitAI(w http.ResponseWriter, r *http.Request) error {
	if err := s.service(r, "worker"); err != nil {
		return err
	}
	input, err := decode(r)
	if err != nil {
		return err
	}
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		ctx := r.Context()
		v, err := aiByID(t, ctx, str(input["reservationId"]))
		if err != nil {
			return err
		}
		cost, a, b, err := exactAIUsage(input, "costUsd", v.job != "")
		if err != nil {
			return err
		}
		if v.committed {
			if v.job != "" && (v.cost != cost || v.input != a || v.output != b) {
				return errStatus(409, "AI usage receipt conflicts")
			}
			return nil
		}
		if v.job != "" && v.outcome != "handoff_started" {
			return errStatus(409, "AI reservation is not authorized for automatic commit")
		}
		_, err = t.Exec(ctx, `UPDATE creata_ai_reservations SET cost=$2,input_tokens=$3,output_tokens=$4,committed=true,committed_at=now(),outcome=CASE WHEN job_id IS NOT NULL THEN 'committed' ELSE outcome END WHERE id=$1`, v.id, cost, a, b)
		if err != nil {
			return err
		}
		if v.job != "" {
			job, err := t.Get(ctx, "job", v.job)
			if err != nil {
				return err
			}
			if boolean(job["requiresAIReconciliation"]) {
				unresolved, err := aiUnresolved(t, ctx, v.job)
				if err != nil {
					return err
				}
				if unresolved == "" {
					delete(job, "requiresAIReconciliation")
					delete(job, "aiReservationId")
				} else {
					job["aiReservationId"] = unresolved
				}
				if err = t.Put(ctx, "job", job); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	respond(w, 200, Doc{"ok": true})
	return nil
}
func (s *Server) reconcileAI(w http.ResponseWriter, r *http.Request) error {
	actor, err := s.require(r, true)
	if err != nil {
		return err
	}
	if err = requireRole(actor, "admin"); err != nil {
		return err
	}
	input, err := decode(r)
	if err != nil {
		return err
	}
	proof, outcome := strings.TrimSpace(str(input["proof"])), str(input["outcome"])
	if proof == "" || len(proof) > 4000 || !has([]string{"not_charged", "charged"}, outcome) {
		return errStatus(400, "Reconciliation evidence and outcome required")
	}
	var cost float64
	var a, b int64
	if outcome == "not_charged" {
		for _, key := range []string{"actualCostUsd", "inputTokens", "outputTokens"} {
			if value, ok := input[key]; ok {
				n, valid := value.(float64)
				if !valid || n != 0 {
					return errStatus(400, "Not charged must have zero actual usage")
				}
			}
		}
	}
	if outcome == "charged" {
		cost, a, b, err = exactAIUsage(input, "actualCostUsd", true)
		if err != nil {
			return err
		}
	}
	var job Doc
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		ctx := r.Context()
		v, err := aiByID(t, ctx, str(input["reservationId"]))
		if err != nil {
			return err
		}
		if v.job != r.PathValue("id") {
			return errStatus(409, "Reservation belongs to a different job")
		}
		job, err = t.Get(ctx, "job", v.job)
		if err != nil {
			return err
		}
		if v.resolvedAt != nil {
			if v.proof == proof && v.resolution == outcome && v.cost == cost && v.input == a && v.output == b {
				return nil
			}
			return errStatus(409, "Reconciliation already resolved with different evidence")
		}
		if v.committed || !has([]string{"handoff_started", "unknown"}, v.outcome) || str(job["status"]) != "failed" || !boolean(job["requiresAIReconciliation"]) {
			return errStatus(409, "Reservation is not awaiting manual reconciliation")
		}
		final := "committed"
		if outcome == "not_charged" {
			final = "known_rejected"
		}
		if _, err = t.Exec(ctx, `UPDATE creata_ai_reservations SET committed=true,committed_at=now(),cost=$2,input_tokens=$3,output_tokens=$4,outcome=$5,resolved_at=now(),resolution_by=$6,resolution_proof=$7,resolution_outcome=$8 WHERE id=$1`, v.id, cost, a, b, final, actor["id"], proof, outcome); err != nil {
			return err
		}
		unresolved, err := aiUnresolved(t, ctx, v.job)
		if err != nil {
			return err
		}
		if unresolved == "" {
			delete(job, "requiresAIReconciliation")
			delete(job, "aiReservationId")
		} else {
			job["aiReservationId"] = unresolved
		}
		job["updatedAt"] = now()
		if err = t.Put(ctx, "job", job); err != nil {
			return err
		}
		return t.Audit(ctx, actor, "job.reconcile_ai", v.job, Doc{"reservationId": v.id, "outcome": outcome, "proof": proof, "actualCostUsd": cost})
	})
	if err != nil {
		return err
	}
	delete(job, "leaseToken")
	respond(w, 200, job)
	return nil
}
