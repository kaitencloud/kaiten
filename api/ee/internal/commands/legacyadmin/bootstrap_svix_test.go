package legacyadmin

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestSplitUniqueNonEmpty(t *testing.T) {
	t.Parallel()

	tests := map[string]struct {
		in   string
		want []string
	}{
		"empty":                 {in: "", want: nil},
		"only separators":       {in: " , ,", want: nil},
		"trimmed, in order":     {in: " b , a ", want: []string{"b", "a"}},
		"a duplicate kept once": {in: "a,b, a", want: []string{"a", "b"}},
		"a leading empty entry": {in: ",checkout", want: []string{"checkout"}},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			assert.Equal(t, test.want, splitUniqueNonEmpty(test.in))
		})
	}
}
