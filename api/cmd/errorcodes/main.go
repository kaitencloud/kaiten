// Command errorcodes prints the problem codes the API can answer, as the JSON
// of app/error-codes.json, to standard output.
//
// It reads the production source of the module the way tests/architecture
// reads it for Appendix A (see internal/errorcodes), so the list needs neither
// a running server nor a database. The console's mocks and tests are checked
// against it: a mocked refusal must carry a code the API answers, with the
// status the API answers it with.
//
// It fails, writing nothing, when a code is answered with two statuses or
// with none.
//
// Usage, from the api directory:
//
//	go run ./cmd/errorcodes > ../app/error-codes.json
//
// `task generate:oas` does that.
package main

import (
	"fmt"
	"os"

	"github.com/kaitencloud/kaiten/api/internal/errorcodes"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "errorcodes:", err)
		os.Exit(1)
	}
}

func run() error {
	pkgs, err := errorcodes.Load(".")
	if err != nil {
		return err
	}
	catalog, err := errorcodes.Read(pkgs).Catalog()
	if err != nil {
		return err
	}
	out, err := catalog.JSON()
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(out)
	return err
}
