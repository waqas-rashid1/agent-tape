# Security policy

This is pre-1.0 software. Security fixes target the latest main revision; there are no supported older release lines yet.

Report vulnerabilities privately through GitHub's “Report a vulnerability” action if private vulnerability reporting is enabled. If unavailable, contact repository owner @waqas-rashid1 through a private contact channel listed on their GitHub profile. If none is available, open an issue requesting a private reporting channel without technical vulnerability details. Never post credentials, exploit details or private tapes publicly. Maintainers must enable private vulnerability reporting before release.

Tapes may contain secrets, prompts, proprietary code, file contents, shell output, MCP responses and environment values. Review and redact before capture and before sharing. Prefer allowlisted fields. Redaction can alter replay semantics: use the same redacted representation at recording and replay boundaries. Do not edit a sealed artifact and continue to trust its original seal; recapture sanitized evidence and disclose changed inputs.

Full replay freezes wrapped callbacks only. Imported modules and unwrapped orchestration run as trusted local code with the current process permissions. Never execute an unknown agent module. AgentTape is not a sandbox and does not prevent network or filesystem I/O outside wrappers. Do not load untrusted or oversized tapes; parsing is in-memory. Counterfactual patches are exploratory data, not fix evidence.

SHA-256 seals provide integrity checks, not authenticity. A person who can rewrite a tape can reseal it. Keep artifacts in trusted storage. Tape files are created exclusively with POSIX mode 0600, but storage/OS access controls remain your responsibility. Keep credentials in a credential manager or CI secret store; never commit or paste tokens into issues or chat.
