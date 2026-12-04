package config

import (
	"path/filepath"
	"testing"
)

func TestAPIKeyConfigurationPrecedenceAndRoundTrip(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	if err := Save(path, Config{Host: "https://example.invalid", APIKey: "file-key"}); err != nil {
		t.Fatal(err)
	}
	loaded, err := Load(path)
	if err != nil || loaded.APIKey != "file-key" || loaded.Username != "" {
		t.Fatalf("loaded=%+v err=%v", loaded, err)
	}
	t.Setenv("HYPERBDR_API_KEY", "")
	for _, tc := range []struct {
		name, env string
		want      string
	}{
		{name: "file", want: "file-key"},
		{name: "env", env: "env-key", want: "env-key"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("HYPERBDR_API_KEY", tc.env)
			got, err := ResolveWithPaths(Flags{}, path, filepath.Join(t.TempDir(), "token.json"))
			if err != nil {
				t.Fatal(err)
			}
			if got.APIKey != tc.want {
				t.Fatalf("api_key=%q want %q", got.APIKey, tc.want)
			}
		})
	}
}
