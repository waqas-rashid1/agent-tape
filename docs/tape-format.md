# Tape format v1

UTF-8 JSONL, `.tape.jsonl`, one record per line, terminal newline required:

1. Header: `{"type":"header","version":1,"snapshotId":null}`. Optional snapshot binding is a string instead of null. No cloud calls or snapshot restoration.
2. Zero or more call records with contiguous zero-based `seq`, `kind`, exact `name`, `input`, `inputHash`, `structuralHash`, and `outcome`.
3. Result: `{"type":"result","failure":null}` or a failure descriptor.
4. Seal: `{"type":"seal","algorithm":"sha256","digest":"…"}` over the exact preceding UTF-8 bytes, including their newlines.

Kinds: `llm`, `tool`, `mcp`, `shell`, `fs`, `git`. Outcomes are `{ ok: true, value: JSON }` or `{ ok: false, error: { name, message, failure } }`. Failure descriptors contain `errorClass`, `span`, `routeSuffix`, nullable `assertionId` and `signature`. Signature is SHA-256 over canonical JSON of the first four fields. Input hash is SHA-256 over canonical input; structural hash includes kind/name and the normalized input documented in README.

Canonical serialization sorts object keys, preserves arrays, and rejects undefined, nonfinite numbers, negative zero, cycles, sparse arrays and non-JSON objects. Hashes do not replace stored inputs. Parsing verifies seal, schema, call order, input hashes and failure signatures. TraceDiff reports the first changed header, boundary kind/name/input/outcome, missing call or final result.

This is a complete-run artifact format, not a crash recovery journal. Recording currently buffers calls in memory and writes after orchestration ends. A killed process has no guaranteed tape. Writes refuse to overwrite existing files and create mode 0600 on POSIX. Keep tapes small enough to fit memory; read only trusted local files. Format version changes require explicit compatibility handling.

A seal detects accidental changes. It is not a keyed authenticator, digital signature, attestation or proof of trusted capture. Distribute artifacts over a trusted channel. Tapes intentionally omit timestamps by default; boundary timestamps remain part of strict inputs when supplied by the integration.
