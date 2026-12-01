package server

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humafiber"
	"github.com/gofiber/fiber/v3"

	kaitenhuma "github.com/kaitencloud/kaiten/api/internal/infrastructure/http/huma"
	kaitenerrors "github.com/kaitencloud/kaiten/api/pkg/apierrors"
)

// TestAccessLogCarriesTheProblemCode: the access log line of a huma
// operation's refusal names its code -- and nothing else of the body, whose
// detail can carry what the caller sent.
func TestAccessLogCarriesTheProblemCode(t *testing.T) {
	var logs bytes.Buffer
	s := &Server{deps: Dependencies{Logger: slog.New(slog.NewJSONHandler(&logs, nil))}}
	router := s.newRouter()
	kaitenhuma.SetErrorHandler()
	config := logProblemCodes(kaitenhuma.ConfigureErrors(huma.DefaultConfig("Test", "1.0.0")))
	api := humafiber.NewWithGroup(router, router.Group("/api"), config)

	type output struct{ Body struct{ OK bool } }
	huma.Register(api, huma.Operation{OperationID: "refuse", Method: http.MethodPost, Path: "/refuse"},
		func(context.Context, *struct{}) (*output, error) {
			return nil, kaitenerrors.UnprocessableEntity("Test.Refused", "refused for buyer@example.test")
		})
	huma.Register(api, huma.Operation{OperationID: "accept", Method: http.MethodGet, Path: "/accept"},
		func(context.Context, *struct{}) (*output, error) { return &output{}, nil })

	line := func(method, path string, want int) map[string]any {
		t.Helper()
		logs.Reset()
		resp, err := router.Test(httptest.NewRequest(method, path, nil))
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close()
		if resp.StatusCode != want {
			t.Fatalf("%s %s answered %d, want %d", method, path, resp.StatusCode, want)
		}
		if strings.Contains(logs.String(), "buyer@example.test") {
			t.Fatalf("the access log carries the problem's detail: %s", logs.String())
		}
		var entry map[string]any
		if err := json.Unmarshal(bytes.TrimSpace(logs.Bytes()), &entry); err != nil {
			t.Fatalf("one access log line expected, got %q: %v", logs.String(), err)
		}
		return entry
	}

	refused := line(http.MethodPost, "/api/refuse", fiber.StatusUnprocessableEntity)
	if refused["code"] != "Test.Refused" {
		t.Fatalf("code = %v, want Test.Refused; line: %v", refused["code"], refused)
	}
	if _, ok := line(http.MethodGet, "/api/accept", fiber.StatusOK)["code"]; ok {
		t.Fatal("a success carries no code")
	}
}
