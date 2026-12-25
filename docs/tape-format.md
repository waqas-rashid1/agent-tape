# Tape format v1

UTF-8 JSONL, `.tape.jsonl`, one record per line, terminal newline required:

1. Header: `{"type":"header","version":1,"snapshotId":null}`. Optional snapshot binding is a string instead of null. No cloud calls or snapshot restoration.
2. Zero or more call records with contiguous zero-based `seq`, `kind`, exact `name`, `input`, `inputHash`, `structuralHash`, and `outcome`.
3. Result: `{"type":"result","failure":null}` or a failure descriptor.
4. Seal: `{"type":"seal","algorithm":"sha256","digest":"…"}` over the exact preceding UTF-8 bytes, including their newlines.

Kinds: `llm`, `tool`, `mcp`, `shell`, `fs`, `git`. Outcomes are `{ ok: true, value: JSON }` or `{ ok: false, error: { name, message, failure } }`. New error envelopes may also include builtinType (one of Error, TypeError, RangeError, ReferenceError, SyntaxError, URIError, EvalError) and properties (a plain JSON object of safe enumerable error fields). The public error name may differ from its failure class. Legacy envelopes without these fields remain valid and retain their original generic Error replay. Reserved prototype/name/message/stack/cause fields are forbidden in properties. Failure descriptors contain `errorClass`, `span`, `routeSuffix`, nullable `assertionId` and `signature`. Signature is SHA-256 over canonical JSON of the first four fields. Input hash is SHA-256 over canonical input; structural hash includes kind/name and the normalized input documented in README.

Canonical serialization sorts object keys, preserves arrays, and rejects undefined, nonfinite numbers, negative zero, cycles, sparse arrays and non-JSON objects. Hashes do not replace stored inputs. Parsing verifies seal, schema, call order, input hashes and failure signatures. TraceDiff reports the first changed header, boundary kind/name/input/outcome, missing call or final result.

This is a complete-run artifact format, not a crash recovery journal. Recording currently buffers calls in memory and writes after orchestration ends. A killed process has no guaranteed tape. Writes sync a mode-0600 temporary file, then atomically publish through an exclusive hard link, refusing existing files and symlinks. Destination filesystems must support hard links. Process death can leave an orphan .agenttape-\*.tmp file; it is never treated as a completed tape. Directory metadata durability across power loss is filesystem-dependent. In-memory readers default to 64 MiB; streaming operations default to 512 MiB with a 64 MiB line cap. Calls are limited to 100000 and JSON nesting to 100; recording still buffers in memory. Readers reject invalid UTF-8, non-files, excessive size and invalid schemas. Read only trusted local files. Format version changes require explicit compatibility handling.

A seal detects accidental changes. It is not a keyed authenticator, digital signature, attestation or proof of trusted capture. Distribute artifacts over a trusted channel. Tapes intentionally omit timestamps by default; boundary timestamps remain part of strict inputs when supplied by the integration.

## v0.2.0 additions

See the [v0.2.0 upgrade contract](upgrade-0.2.md) for new APIs and commands, legacy compatibility, streaming limits, redaction restrictions and remaining design work. v0.2.0 is published; existing v1 tape behavior is preserved.

For v0.3.0 source APIs, read the [disk sessions, journals and integration contract](upgrade-0.3.md).
