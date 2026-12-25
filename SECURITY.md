# Security policy

This is pre-1.0 software. Security fixes target the latest main revision; there are no supported older release lines yet.

Report vulnerabilities privately using [GitHub private vulnerability reporting](https://github.com/waqas-rashid1/agent-tape/security/advisories/new), which is enabled for this repository. Never post credentials, exploit details or private tapes publicly. If reporting is temporarily unavailable, contact repository owner @waqas-rashid1 through a private contact channel listed on their GitHub profile. If none is available, open an issue requesting a private reporting channel without technical vulnerability details.

Tapes may contain secrets, prompts, proprietary code, file contents, shell output, MCP responses and environment values. Review and redact before capture and before sharing. Prefer allowlisted fields. Redaction can alter replay semantics: use the same redacted representation at recording and replay boundaries. Do not edit a sealed artifact and continue to trust its original seal; recapture sanitized evidence and disclose changed inputs.

Full replay freezes wrapped callbacks only. Imported modules and unwrapped orchestration run as trusted local code with the current process permissions. Never execute an unknown agent module. AgentTape is not a sandbox and does not prevent network or filesystem I/O outside wrappers. Readers limit artifacts to 64 MiB, 100000 calls and JSON depth 100 and reject invalid UTF-8; parsing still occurs in memory, and recording can buffer large live data before serialization. Avoid untrusted tapes. The CLI uses separate worker processes, 60-second per-run deadlines and a 1 MiB log limit, but workers retain the parent environment and permissions. The deadline kills the worker, not an entire process tree; use runner/container limits for descendants. Counterfactual patches are exploratory data, not fix evidence.

SHA-256 seals provide integrity checks, not authenticity. A person who can rewrite a tape can reseal it. Keep artifacts in trusted storage. Tape files are synced and atomically published without overwrite using hard links, with POSIX mode 0600, but storage/OS access controls remain your responsibility. Keep credentials in a credential manager or CI secret store; never commit or paste tokens into issues or chat.

## v0.2.0 additions

See the [v0.2.0 upgrade contract](docs/upgrade-0.2.md) for new APIs and commands, legacy compatibility, streaming limits, redaction restrictions and remaining design work. v0.2.0 is published; existing v1 tape behavior is preserved.

For v0.3.0 source APIs, read the [disk sessions, journals and integration contract](docs/upgrade-0.3.md).
