#!/usr/bin/env bash
set -Eeuo pipefail

usage() {
  cat <<'EOF'
Usage:
  install-linux-agent-ssh.sh --target user@host --endpoint https://host:port [options]
  install-linux-agent-ssh.sh --target user@host --endpoint https://host:port --install < platform-install-command

Options:
  --target USER@HOST       SSH destination
  --endpoint URL           Expected HyperBDR endpoint (scheme, host, optional port)
  --service-name NAME      Exact systemd service name when automatic discovery is ambiguous
  --config-file PATH       Remote Agent config file to inspect for its endpoint
  --identity-file PATH     Use this SSH private key
  --password-env NAME      Use SSH password from environment variable NAME
  --skip-host-key-check    Do not verify the SSH server host key
  --install                Install only when no matching Agent service/process exists
  -h, --help               Show this help

Without --install, the script performs a read-only preflight.
The installer command is read from stdin and is never placed in process arguments.
Choose one authentication mode: --identity-file/SSH agent/default key, or
--password-env. Password authentication requires sshpass; the password is never
printed or placed in SSH arguments. The modes do not fall back to each other.
EOF
}

target=
endpoint=
service_name=
config_file=
password_env=
identity_file=
skip_host_key_check=0
install_mode=0

while (($#)); do
  case "$1" in
    --target) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; target=$2; shift 2 ;;
    --endpoint) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; endpoint=$2; shift 2 ;;
    --service-name) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; service_name=$2; shift 2 ;;
    --config-file) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; config_file=$2; shift 2 ;;
    --password-env) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; password_env=$2; shift 2 ;;
    --identity-file) [[ $# -ge 2 ]] || { usage >&2; exit 2; }; identity_file=$2; shift 2 ;;
    --skip-host-key-check) skip_host_key_check=1; shift ;;
    --install) install_mode=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
done

if [[ -z $target || -z $endpoint ]]; then
  usage >&2
  exit 2
fi
if [[ ! $target =~ ^[A-Za-z0-9_.-]+@[A-Za-z0-9_.:-]+$ ]]; then
  echo "Invalid SSH target; expected user@host." >&2
  exit 2
fi
if [[ ! $endpoint =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/?$ ]]; then
  echo "Endpoint must be an HTTPS origin without a path or credentials." >&2
  exit 2
fi
endpoint=${endpoint%/}
if [[ -n $service_name && ! $service_name =~ ^[A-Za-z0-9_.@-]+\.service$ ]]; then
  echo "Service name must be an exact systemd unit name ending in .service." >&2
  exit 2
fi
if [[ -n $config_file && ! $config_file =~ ^/[A-Za-z0-9_./-]+$ ]]; then
  echo "Config file must be an absolute remote path without whitespace." >&2
  exit 2
fi
if [[ -n $password_env && -n $identity_file ]]; then
  echo "Choose either password authentication or an identity file, not both." >&2
  exit 2
fi
if [[ -n $identity_file &&
      ( ! $identity_file =~ ^/[A-Za-z0-9_./-]+$ || ! -f $identity_file || ! -r $identity_file ) ]]; then
  echo "Identity file must be an absolute readable file path without whitespace." >&2
  exit 2
fi

install_command=
if ((install_mode)); then
  install_command=$(cat)
  if [[ -z $install_command ]]; then
    echo "--install requires the platform-generated command on stdin." >&2
    exit 2
  fi
fi

ssh_options=(-T -o ConnectTimeout=10)
if ((skip_host_key_check)); then
  ssh_options+=(-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null)
fi
ssh_base=(ssh "${ssh_options[@]}" -o BatchMode=yes -- "$target")
if [[ -n $password_env ]]; then
  [[ $password_env =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || {
    echo "Password environment variable name is invalid." >&2
    exit 2
  }
  command -v sshpass >/dev/null 2>&1 || {
    echo "--password-env requires the sshpass utility." >&2
    exit 2
  }
  [[ -n ${!password_env-} ]] || {
    echo "Password environment variable is empty or unset." >&2
    exit 2
  }
  # sshpass reads only SSHPASS; keep the caller's variable name out of the
  # SSH command while exposing the value only to this child process.
  export SSHPASS="${!password_env}"
  ssh_base=(sshpass -e ssh "${ssh_options[@]}" -o BatchMode=no -o PreferredAuthentications=password \
    -o PubkeyAuthentication=no -o KbdInteractiveAuthentication=no \
    -o NumberOfPasswordPrompts=1 -o ConnectTimeout=10 -- "$target")
elif [[ -n $identity_file ]]; then
  ssh_base=(ssh "${ssh_options[@]}" -o BatchMode=yes -o IdentitiesOnly=yes -i "$identity_file" \
    -o ConnectTimeout=10 -- "$target")
fi

remote_check() {
  "${ssh_base[@]}" "sudo -n bash -s -- '$endpoint' '$service_name' '$config_file'" <<'REMOTE'
set -Eeuo pipefail
expected=$1
requested_service=$2
config_file=$3
os_id=unknown
arch=$(uname -m)
if [[ -r /etc/os-release ]]; then
  . /etc/os-release
  os_id=${ID:-unknown}
fi

if ! command -v systemctl >/dev/null 2>&1; then
  printf 'RESULT|UNSUPPORTED|||%s|%s\n' "$os_id" "$arch"
  exit 0
fi

pattern='(egisplus.?agent|hyper.?exporter.?agent|hyper.?bdr|hyper.?motion|disk.?sync|disksync|dsyncagent|source.?proxy)'
units=()
if [[ -n $requested_service ]]; then
  if systemctl list-unit-files --type=service --no-legend "$requested_service" 2>/dev/null |
      awk -v unit="$requested_service" '$1 == unit {found=1} END {exit !found}'; then
    units=("$requested_service")
  fi
else
  while IFS= read -r unit; do
    [[ -n $unit ]] && units+=("$unit")
  done < <(
    systemctl list-units --all --type=service --no-legend --no-pager |
      awk -v pattern="$pattern" 'tolower($1) ~ pattern || tolower($NF) ~ pattern {print $1}' |
      sort -u
  )
fi

if ((${#units[@]} > 1)); then
  printf 'RESULT|AMBIGUOUS|%s|%s|%s\n' "${#units[@]}" "$os_id" "$arch"
  exit 0
fi

if ((${#units[@]} == 0)); then
  if ps -eo comm= 2>/dev/null | grep -Eiq "$pattern"; then
    printf 'RESULT|UNMANAGED_AGENT|||%s|%s\n' "$os_id" "$arch"
  else
    printf 'RESULT|NO_AGENT|||%s|%s\n' "$os_id" "$arch"
  fi
  exit 0
fi

unit=${units[0]}
state=$(systemctl is-active "$unit" 2>/dev/null || true)
exec_start=$(systemctl show "$unit" --property=ExecStart --value 2>/dev/null || true)
evidence=$exec_start
if [[ -r $config_file ]]; then
  evidence+=$'\n'
  evidence+=$(<"$config_file")
fi
if [[ -r /usr/local/hyper_exporter/.setup_done ]]; then
  evidence+=$'\n'
  evidence+=$(</usr/local/hyper_exporter/.setup_done)
fi
endpoint_state=unknown
# Compare whole origins, never substrings (host:10443 must not match host:104430).
found_endpoint=$(
  grep -Eo 'https?://[^/[:space:]"]+' <<<"$evidence" |
    tr -d "'" || true
)
if grep -Fxiq -- "$expected" <<<"$found_endpoint"; then
  endpoint_state=target
elif [[ -n $found_endpoint ]]; then
  endpoint_state=other
fi

case "$endpoint_state" in
  target) printf 'RESULT|TARGET|%s|%s|%s|%s\n' "$unit" "$state" "$os_id" "$arch" ;;
  other) printf 'RESULT|OTHER|%s|%s|%s|%s\n' "$unit" "$state" "$os_id" "$arch" ;;
  *) printf 'RESULT|UNKNOWN_ENDPOINT|%s|%s|%s|%s\n' "$unit" "$state" "$os_id" "$arch" ;;
esac
REMOTE
}

read_check() {
  local output
  output=$(remote_check) || {
    echo "SSH preflight failed. Check SSH credentials and non-interactive sudo." >&2
    return 1
  }
  IFS='|' read -r result status service state os_id arch <<<"$output"
  printf '%s\n' "$output"
}

check_output=$(read_check) || exit 1
IFS='|' read -r _ status service state os_id arch <<<"$check_output"
printf 'Preflight: distro=%s arch=%s state=%s\n' "${os_id:-unknown}" "${arch:-unknown}" "$status"

case "$status" in
  TARGET)
    if [[ $state == active ]]; then
      echo "Agent already targets the requested environment and is running; no install performed."
      exit 0
    fi
    if ((!install_mode)); then
      printf 'Agent service %s targets this environment but is %s. Re-run with --install to start it.\n' "$service" "$state"
      exit 0
    fi
    "${ssh_base[@]}" "sudo -n systemctl start '$service'"
    ;;
  OTHER)
    printf 'Agent service %s appears to target another environment; no changes were made.\n' "$service" >&2
    echo "Obtain user approval and use the vendor-supported uninstall procedure separately." >&2
    exit 20
    ;;
  UNKNOWN_ENDPOINT)
    printf 'Could not verify the endpoint for existing service %s; no changes were made.\n' "$service" >&2
    echo "Provide the exact --config-file or inspect the host manually." >&2
    exit 21
    ;;
  AMBIGUOUS|UNMANAGED_AGENT)
    printf 'Agent detection is ambiguous (%s); no changes were made.\n' "$status" >&2
    echo "Identify the exact service and inspect the host before proceeding." >&2
    exit 22
    ;;
  UNSUPPORTED)
    echo "Target does not appear to use systemd; no changes were made." >&2
    exit 23
    ;;
  NO_AGENT)
    if ((!install_mode)); then
      echo "No matching Agent service/process found. Preflight only; pass the platform command on stdin with --install to install."
      exit 0
    fi
    printf '%s\n' "$install_command" |
      "${ssh_base[@]}" "sudo -n bash -s"
    ;;
  *)
    echo "Unrecognized preflight response; no changes were made." >&2
    exit 24
    ;;
esac

verify_output=$(read_check) || exit 1
IFS='|' read -r _ verify_status verify_service verify_state verify_os verify_arch <<<"$verify_output"
printf 'Post-install: distro=%s arch=%s state=%s\n' "${verify_os:-unknown}" "${verify_arch:-unknown}" "$verify_status"
if [[ $verify_status != TARGET || $verify_state != active ]]; then
  echo "Agent installation/start could not be verified as running against the requested endpoint." >&2
  exit 25
fi
echo "Agent service is running and its configured endpoint matches the requested environment."
