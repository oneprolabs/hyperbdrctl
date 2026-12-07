package config

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestNativeWindowsConfigTokenAndKeyHavePrivateDACLs(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "private")
	configPath := filepath.Join(dir, "config.json")
	tokenPath := filepath.Join(dir, "token.json")
	if err := Save(configPath, Config{Username: "synthetic-user", Password: "synthetic-only"}); err != nil {
		t.Fatal(err)
	}
	if err := SaveToken(tokenPath, Token{Token: "synthetic-only"}); err != nil {
		t.Fatal(err)
	}
	script := `$ErrorActionPreference='Stop';` +
		`$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;` +
		`$root=$env:HYPERBDR_ACL_TEST_ROOT;` +
		`foreach($name in @('','config.json','config.json.key','token.json')) {` +
		`if($name -eq ''){$acl=[IO.Directory]::GetAccessControl($root)}` +
		`else{$acl=[IO.File]::GetAccessControl([IO.Path]::Combine($root,$name))};` +
		`if(-not $acl.AreAccessRulesProtected){throw 'Inherited private DACL'};` +
		`$rules=$acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]);` +
		`foreach($rule in $rules){` +
		`if($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -ne $sid){` +
		`throw 'Unexpected private file reader'}}}`
	cmd := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
		"-NoProfile", "-NonInteractive", "-Command", script)
	cmd.Env = append(os.Environ(), "HYPERBDR_ACL_TEST_ROOT="+dir)
	if output, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("native Windows private DACL acceptance failed: %v\n%s", err, output)
	}
}
