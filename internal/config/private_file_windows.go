package config

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

func restrictPrivate(path string, directory bool) error {
	root := os.Getenv("SystemRoot")
	if !filepath.IsAbs(root) {
		return fmt.Errorf("absolute Windows system directory is required")
	}
	kind := "File"
	inherit := "None"
	if directory {
		kind = "Directory"
		inherit = "ContainerInherit, ObjectInherit"
	}
	// Only fixed script text reaches PowerShell; the path travels via the environment.
	script := `$ErrorActionPreference='Stop';` +
		`$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User;` +
		`$acl=New-Object System.Security.AccessControl.` + kind + `Security;` +
		`$acl.SetAccessRuleProtection($true,$false);` +
		`$rule=New-Object System.Security.AccessControl.FileSystemAccessRule($sid,'FullControl','` +
		inherit + `','None','Allow');$acl.AddAccessRule($rule);` +
		`[System.IO.` + kind + `]::SetAccessControl($env:HYPERBDR_PRIVATE_PATH,$acl)`
	cmd := exec.Command(filepath.Join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
		"-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.Env = append(os.Environ(), "HYPERBDR_PRIVATE_PATH="+path)
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("cannot protect private Windows file: %w", err)
	}
	return nil
}
