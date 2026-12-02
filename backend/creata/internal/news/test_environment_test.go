package news

import (
	"context"
	"testing"
)

func TestVerificationSchemaRejectsUnsafeTargetsBeforeConnecting(t *testing.T) {
	for _, c := range []struct{ env, dsn, name string }{{"production", "postgres://creata@127.0.0.1/creata_test", "verify_0123456789abcdef"}, {"test", "postgres://creata@127.0.0.1/creata", "verify_0123456789abcdef"}, {"test", "postgres://creata@example.org/creata_test", "verify_0123456789abcdef"}, {"test", "postgres://creata@127.0.0.1/creata_test", "public"}, {"test", "postgres://creata@127.0.0.1/creata_test", "verify_abc;DROP SCHEMA public"}} {
		if _, e := IsolatedTestSchema(context.Background(), c.env, c.dsn, c.name, true); e == nil {
			t.Fatal("unsafe verification target accepted", c)
		}
	}
}

func TestVerificationDatabaseRejectsConnectionRoutingOptions(t *testing.T) {
	for _, dsn := range []string{
		"postgres://qa@127.0.0.1/creata_test?host=example.invalid",
		"postgres://qa@127.0.0.1/creata_test?dbname=creata",
		"postgres://qa@127.0.0.1/creata_test?search_path=public",
		"postgres://qa@127.0.0.1/creata_test?application_name=a&application_name=b",
		"https://localhost/creata_test",
		"postgres://qa@localhost/creata_test#fragment",
	} {
		if _, err := isolatedTestDatabase(dsn); err == nil {
			t.Fatal("unsafe fixture connection accepted")
		}
	}
	if _, err := isolatedTestDatabase("postgresql://qa@127.0.0.1:5432/creata_test?sslmode=disable&application_name=qa"); err != nil {
		t.Fatal(err)
	}
}
