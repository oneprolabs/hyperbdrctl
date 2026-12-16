# HyperBDR Skills and Plugin

This directory is the distributable source for the conversational HyperBDR
workflow plugin. It does not change the CLI's commands or default configuration.
The bundled guides, prompts, templates and installer messages are in English.

## Layout

```text
skill/
  hyperbdr-workflow-plugin/
    .codex-plugin/plugin.json
    skills/hyperbdr-login/
    skills/hyperbdr-workflow/
    scripts/
    templates/
    LICENSE
    README.md
  tools/
    workflow_plugin.py
    test_workflow_plugin.py
```

Load the complete [plugin directory](hyperbdr-workflow-plugin/README.md).
Skill-only hosts must load both skill folders while retaining their surrounding
shared scripts and templates. Copying an individual `SKILL.md` is not sufficient.
After loading, ask `Start the HyperBDR onboarding guide`. Installation does not automatically
start the guide or perform external operations.

## Included Capabilities

| Area | Scope |
| --- | --- |
| Beginner guide | Seven entries, including login, new source registration, target setup and the complete DR workflow |
| Login | User-selected deployment URL, automatically created private credential file, isolated CLI settings, explicitly authorized test-only TLS bypass |
| Source Agents | Local OS/version/architecture detection; Linux SSH and Windows WinRM helpers; existing Agent endpoint/service checks; separately authorized reinstall |
| License | Post-login inventory, quota and seven-day expiry warnings, registration code, private activation file, activation verification, Sync/Drill quota checks |
| Block targets | Separate OpenStack, Huawei and Alibaba account, gateway and complete boot-config references; dynamic resource discovery and disk mappings |
| Object targets | Custom S3, Huawei OBS and Alibaba OSS onboarding; blank provider templates and conversational bucket selection |
| DR lifecycle | Boot configuration, Sync, Drill, task monitoring and precise resource verification; resume uncertain tasks instead of resubmitting |
| Cleanup | Separately confirmed validation-host cleanup, source deregistration, gateway/account deletion and Agent reinstall decisions |
| CLI lifecycle | Native platform selection, latest stable release checks, checksum verification, isolated cache, concurrent installation and per-workflow version pins |
| Browser helpers | Controller browser launch and manual return; experimental OAuth/PKCE and API Adapter foundations |

These are conversation-driven workflows and helpers, not an autonomous daemon.
Monitoring requires a live host session. Windows/macOS native execution and a
complete live release download still require verification beyond Linux offline
tests. Browser return alone does not prove login; complete SaaS OAuth depends on
a confirmed service contract and is not claimed as working integration.

All external writes require stage-specific confirmation. WinRM setup and remote
control require separate authorization and an existing management channel.
Boot-config requires complete discovered parameters, not a minimum request.
Do not copy credentials from a development installation into this directory.

## Validate and Package

An optional [npm installer](npm/README.md) provides persistent complete-plugin
installation and a Codex CLI adapter. The package has not yet been published;
the public npx command is a release target, not currently available.

From the repository root:

```bash
python3 skill/tools/workflow_plugin.py check
python3 -m unittest discover -s skill/tools -p test_workflow_plugin.py
node --test skill/hyperbdr-workflow-plugin/scripts/*.test.js skill/hyperbdr-workflow-plugin/skills/hyperbdr-login/scripts/*.test.js
python3 skill/tools/workflow_plugin.py package
```

The package is written to `dist/hyperbdr-workflow-plugin.zip`. It contains only
the plugin, not the development tools, binaries, real credentials, activation
codes, runtime state, screenshots or lab-specific configuration. The archive is
reproducible and preserves the plugin root expected by loaders.
