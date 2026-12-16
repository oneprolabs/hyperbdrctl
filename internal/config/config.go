package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata"
)

const (
	DefaultScene  = "dr"
	DefaultLang   = "en"
	DefaultOutput = "table"
)

type Config struct {
	Host     string `json:"host,omitempty"`
	Username string `json:"username,omitempty"`
	Password string `json:"password,omitempty"`
	APIKey   string `json:"api_key,omitempty"`
	Scene    string `json:"scene,omitempty"`
	Lang     string `json:"lang,omitempty"`
	Insecure bool   `json:"insecure,omitempty"`
	Output   string `json:"output,omitempty"`
	Timezone string `json:"timezone,omitempty"`
	Debug    bool   `json:"debug,omitempty"`
}

type Flags struct {
	Host        string
	Username    string
	Password    string
	Scene       string
	Lang        string
	Insecure    bool
	InsecureSet bool
	Output      string
	Timezone    string
	Vertical    bool
	Debug       bool
	DebugSet    bool
}

type Resolved struct {
	Config
	ConfigPath string
	CachePath  string
}

func Resolve(flags Flags) (Resolved, error) {
	path, err := ConfigPath()
	if err != nil {
		return Resolved{}, err
	}
	cachePath, err := TokenPath()
	if err != nil {
		return Resolved{}, err
	}
	return ResolveWithPaths(flags, path, cachePath)
}

func ResolveLang(flags Flags) (string, error) {
	path, err := ConfigPath()
	if err != nil {
		return "", err
	}
	return ResolveLangWithPath(flags, path)
}

func ResolveLangWithPath(flags Flags, path string) (string, error) {
	cfg, err := Load(path)
	if err != nil {
		return "", err
	}
	cfg = mergeEnv(cfg)
	cfg = mergeFlags(cfg, flags)
	if err := applyDefaults(&cfg); err != nil {
		return "", err
	}
	return cfg.Lang, nil
}

func ResolveWithPaths(flags Flags, path, cachePath string) (Resolved, error) {
	cfg, err := Load(path)
	if err != nil {
		return Resolved{}, err
	}

	cfg = mergeEnv(cfg)
	cfg = mergeFlags(cfg, flags)
	if err := applyDefaults(&cfg); err != nil {
		return Resolved{}, err
	}
	if err := Validate(cfg); err != nil {
		return Resolved{}, err
	}
	return Resolved{Config: cfg, ConfigPath: path, CachePath: cachePath}, nil
}

func Load(path string) (Config, error) {
	var cfg Config
	if _, err := os.Lstat(path); err == nil {
		if err := ensurePrivateDir(filepath.Dir(path)); err != nil {
			return cfg, err
		}
		if err := protectPrivateFile(path); err != nil {
			return cfg, err
		}
	}
	b, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return cfg, nil
		}
		return cfg, err
	}
	if len(strings.TrimSpace(string(b))) == 0 {
		return cfg, nil
	}
	if err := json.Unmarshal(b, &cfg); err != nil {
		return cfg, fmt.Errorf("read config %s: %w", path, err)
	}
	cfg.Password, err = decodePassword(path, cfg.Username, cfg.Password)
	if err != nil {
		return Config{}, fmt.Errorf("read config %s: %w", path, err)
	}
	return cfg, nil
}

func Save(path string, cfg Config) error {
	normalized, err := Normalize(cfg)
	if err != nil {
		return err
	}
	if err := ensurePrivateDir(filepath.Dir(path)); err != nil {
		return err
	}
	stored := normalized
	stored.Password, err = encodePassword(path, stored.Username, stored.Password)
	if err != nil {
		return fmt.Errorf("write config %s: %w", path, err)
	}
	b, err := json.MarshalIndent(stored, "", "  ")
	if err != nil {
		return err
	}
	return writePrivateFile(path, append(b, '\n'))
}

func Normalize(cfg Config) (Config, error) {
	if err := applyDefaults(&cfg); err != nil {
		return Config{}, err
	}
	if err := Validate(cfg); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func ConfigPath() (string, error) {
	dir, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "hyperbdrctl", "config.json"), nil
}

func TokenPath() (string, error) {
	dir, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "hyperbdrctl", "token.json"), nil
}

func Validate(cfg Config) error {
	if cfg.Lang != "" && cfg.Lang != "en" && cfg.Lang != "zh_cn" && cfg.Lang != "ja" {
		return fmt.Errorf("unsupported lang %q, expected en, zh_cn, or ja", cfg.Lang)
	}
	if cfg.Output != "" && cfg.Output != "table" && cfg.Output != "json" {
		return fmt.Errorf("unsupported output %q, expected table or json", cfg.Output)
	}
	if cfg.Timezone != "" {
		if _, err := LoadTimezone(cfg.Timezone); err != nil {
			return fmt.Errorf("unsupported timezone %q: expected Local, a valid IANA time zone, or the current native OS zone identifier", cfg.Timezone)
		}
	}
	return nil
}

// LoadTimezone loads an IANA time zone and supports the current native OS zone
// identifier on platforms where it cannot be represented as an IANA name.
func LoadTimezone(name string) (*time.Location, error) {
	location, err := time.LoadLocation(name)
	if err == nil {
		return location, nil
	}
	if location, ok := nativeTimezoneLocation(name); ok {
		return location, nil
	}
	return nil, err
}

func mergeEnv(cfg Config) Config {
	if v := os.Getenv("HYPERBDR_API_KEY"); v != "" {
		cfg.APIKey = v
	}
	if v := os.Getenv("HYPERBDR_HOST"); v != "" {
		cfg.Host = v
	}
	if v := os.Getenv("HYPERBDR_USERNAME"); v != "" {
		cfg.Username = v
	}
	if v := os.Getenv("HYPERBDR_PASSWORD"); v != "" {
		cfg.Password = v
	}
	if v := os.Getenv("HYPERBDR_SCENE"); v != "" {
		cfg.Scene = v
	}
	if v := os.Getenv("HYPERBDR_LANG"); v != "" {
		cfg.Lang = v
	}
	if v := os.Getenv("HYPERBDR_OUTPUT"); v != "" {
		cfg.Output = v
	}
	if v := os.Getenv("HYPERBDR_TIMEZONE"); v != "" {
		cfg.Timezone = v
	}
	if v := os.Getenv("HYPERBDR_INSECURE"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.Insecure = b
		}
	}
	if v := os.Getenv("HYPERBDR_DEBUG"); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			cfg.Debug = b
		}
	}
	return cfg
}

func mergeFlags(cfg Config, flags Flags) Config {
	if flags.Host != "" {
		cfg.Host = flags.Host
	}
	if flags.Username != "" {
		cfg.Username = flags.Username
	}
	if flags.Password != "" {
		cfg.Password = flags.Password
	}
	if flags.Scene != "" {
		cfg.Scene = flags.Scene
	}
	if flags.Lang != "" {
		cfg.Lang = flags.Lang
	}
	if flags.Output != "" {
		cfg.Output = flags.Output
	}
	if flags.Timezone != "" {
		cfg.Timezone = flags.Timezone
	}
	if flags.InsecureSet {
		cfg.Insecure = flags.Insecure
	}
	if flags.DebugSet {
		cfg.Debug = flags.Debug
	}
	return cfg
}

func applyDefaults(cfg *Config) error {
	if cfg.Scene == "" {
		cfg.Scene = DefaultScene
	}
	if cfg.Lang == "" {
		cfg.Lang = DefaultLang
	}
	if cfg.Output == "" {
		cfg.Output = DefaultOutput
	}
	if cfg.Timezone == "" || cfg.Timezone == "Local" {
		timezone, err := systemTimezone()
		if err != nil {
			return err
		}
		cfg.Timezone = timezone
	}
	return nil
}
