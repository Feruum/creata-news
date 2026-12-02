package news

import (
	"encoding/json"
	"strings"
	"time"
)

func validateOpportunity(d Doc) error {
	if e := validateOpportunityPrototypeFields(d); e != nil {
		return e
	}
	if !has([]string{"pending", "approved", "rejected"}, str(d["status"])) {
		return errStatus(400, "Invalid opportunity status")
	}
	approved := str(d["status"]) == "approved"
	for _, key := range []string{"title", "description"} {
		if !approved && d[key] == nil {
			continue
		}
		for _, lang := range []string{"ru", "kk", "en"} {
			value, ok := object(d[key])[lang].(string)
			if approved && (!ok || strings.TrimSpace(value) == "") {
				return errStatus(400, key+" is required in "+lang+" before approval")
			}
		}
	}
	if approved {
		for _, key := range []string{"organization", "type", "country"} {
			if strings.TrimSpace(str(d[key])) == "" {
				return errStatus(400, key+" is required before approval")
			}
		}
	}
	if approved || str(d["url"]) != "" {
		if _, e := canonicalURL(str(d["url"])); e != nil {
			return errStatus(400, "A valid opportunity URL is required")
		}
	}
	if approved || str(d["deadline"]) != "" {
		if parseTime(d["deadline"]).IsZero() {
			return errStatus(400, "A valid deadline is required")
		}
	}
	if d["languages"] != nil {
		if len(array(d["languages"])) == 0 {
			return errStatus(400, "Choose at least one opportunity language")
		}
		for _, l := range array(d["languages"]) {
			if !has([]string{"ru", "kk", "en"}, str(l)) {
				return errStatus(400, "Invalid opportunity language")
			}
		}
	}
	if approved && str(d["photo"]) != "" {
		rights := object(d["photoRights"])
		if strings.TrimSpace(str(rights["credit"])) == "" || strings.TrimSpace(str(rights["rights"])) == "" || boolean(d["needsRightsReview"]) {
			return errStatus(400, "Opportunity photo credit and rights are required before approval")
		}
	}
	return nil
}

// Optional prototype presentation fields share the same persisted document as
// the opportunity. Unrelated edits preserve existing media attribution metadata.
func validateOpportunityPrototypeFields(d Doc) error {
	if value, present := d["photo"]; present {
		photo, ok := value.(string)
		if !ok {
			return errStatus(400, "Opportunity photo must be a string")
		}
		if strings.ContainsAny(photo, "\\\r\n\x00") {
			return errStatus(400, "Invalid opportunity photo URL")
		}
		if photo != "" {
			if strings.HasPrefix(photo, "/") {
				if strings.HasPrefix(photo, "//") {
					return errStatus(400, "Use a site-relative or HTTP(S) photo URL")
				}
			} else if _, e := canonicalURL(photo); e != nil {
				return errStatus(400, "Use a site-relative or HTTP(S) photo URL")
			}
		}
	}
	if value, present := d["forWhom"]; present {
		audience := object(value)
		for _, lang := range []string{"ru", "kk", "en"} {
			if _, ok := audience[lang].(string); !ok {
				return errStatus(400, "Opportunity audience must contain ru, kk and en strings")
			}
		}
	}
	return nil
}

var opportunityBusinessFields = []string{"title", "description", "organization", "type", "url", "country", "deadline", "categoryId", "photo", "photoRights", "needsRightsReview", "languages", "forWhom"}

func opportunityContentHash(o Doc) string {
	fields := Doc{}
	for _, key := range opportunityBusinessFields {
		if value, ok := o[key]; ok {
			fields[key] = value
		}
	}
	encoded, _ := json.Marshal(fields)
	return hash(string(encoded))
}

func verifyOpportunity(o, request Doc, actor string, at time.Time) error {
	source, zone := strings.TrimSpace(str(request["evidenceUrl"])), strings.TrimSpace(str(request["deadlineTimezone"]))
	if actor == "" || zone == "" {
		return errStatus(400, "Evidence and source timezone are required")
	}
	if _, err := canonicalURL(source); err != nil {
		return errStatus(400, "A valid verification source URL is required")
	}
	loc, err := time.LoadLocation(zone)
	if err != nil || zone == "Local" {
		return errStatus(400, "Use an IANA source timezone")
	}
	original := str(o["deadline"])
	instant, err := time.Parse(time.RFC3339Nano, original)
	if err != nil || !instant.After(at) {
		return errStatus(400, "Choose a verified future timestamp with offset")
	}
	_, offset := instant.Zone()
	_, zoneOffset := instant.In(loc).Zone()
	if offset != zoneOffset {
		return errStatus(400, "Deadline offset does not match the source timezone")
	}
	o["deadline"] = instant.UTC().Format(time.RFC3339Nano)
	o["verification"] = Doc{"id": id(), "checkedAt": at.UTC().Format(time.RFC3339Nano), "checkedBy": actor, "evidenceUrl": source, "deadlineTimezone": zone, "sourceTimestamp": original, "contentHash": opportunityContentHash(o)}
	return nil
}

func activeOpportunity(o Doc, at time.Time) bool {
	if str(o["status"]) != "approved" || !parseTime(o["deadline"]).After(at) || validateOpportunity(o) != nil {
		return false
	}
	v := object(o["verification"])
	checked := parseTime(v["checkedAt"])
	if str(v["id"]) == "" || str(v["checkedBy"]) == "" || checked.IsZero() || checked.After(at) || at.Sub(checked) > 7*24*time.Hour || str(v["contentHash"]) != opportunityContentHash(o) {
		return false
	}
	if _, err := canonicalURL(str(v["evidenceUrl"])); err != nil {
		return false
	}
	zone := str(v["deadlineTimezone"])
	loc, err := time.LoadLocation(zone)
	if err != nil || zone == "" || zone == "Local" {
		return false
	}
	source, err := time.Parse(time.RFC3339Nano, str(v["sourceTimestamp"]))
	if err != nil || !source.Equal(parseTime(o["deadline"])) {
		return false
	}
	_, a := source.Zone()
	_, b := source.In(loc).Zone()
	return a == b
}

func publicOpportunity(o Doc, at time.Time) Doc {
	result := clone(o)
	delete(result, "verification")
	delete(result, "verificationId")
	delete(result, "verifiedAt")
	delete(result, "deadlineTimezone")
	if activeOpportunity(o, at) {
		v := object(o["verification"])
		result["verificationId"] = v["id"]
		result["verifiedAt"] = v["checkedAt"]
		result["deadlineTimezone"] = v["deadlineTimezone"]
	}
	return result
}

func updateOpportunityVerification(out, input Doc, actor string, previousHash string, editing, p0 bool, at time.Time) error {
	verify, requested := input["verify"]
	if requested {
		if str(out["status"]) != "approved" {
			return errStatus(400, "Verify only an approved opportunity")
		}
		if editing && (str(input["expectedUpdatedAt"]) == "" || str(input["expectedUpdatedAt"]) != str(out["updatedAt"])) {
			return errStatus(409, "Opportunity changed; reload")
		}
		return verifyOpportunity(out, object(verify), actor, at)
	}
	if str(out["status"]) != "approved" {
		delete(out, "verification")
		return nil
	}
	if editing && len(object(out["verification"])) > 0 && previousHash != opportunityContentHash(out) {
		delete(out, "verification")
		out["status"] = "pending"
		return nil
	}
	if p0 && !activeOpportunity(out, at) {
		return errStatus(409, "A current verified deadline is required before approval")
	}
	return nil
}
