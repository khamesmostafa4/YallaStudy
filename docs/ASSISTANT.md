# Assistant architecture

The assistant uses the existing user-owned API key workflow. No account keys, shared proxy, or automatic paid fallback are included.

- `assistant25.js` contains the provider-independent context budget, local ranking, migration schema, usage parsing, and strict action validation.
- `assistant25-view.js` renders model output without interpreting it as HTML. Basic offline math, tables, lists, and code blocks are supported.
- `AssistantTransport.java` is the native bounded request bridge. It resolves credentials from the existing Android vault, exposes per-request cancellation, and supports SSE streaming, provider model listing, and ordinary JSON responses. Existing OpenAI Chat Completions remain supported; GPT-6 model requests use the Responses API adapter. Model access and endpoint compatibility depend on the user's account; the connection test is explicit.
- The existing WebView app integrates subject selection, progress opt-in, draft and message history, file references, source links, and proposed actions. No action can commit a change without an explicit save confirmation and validation of the current subject, file, or task.
- The local retrieval engine scans bounded text/PDF excerpts; it does not OCR scanned PDFs or claim full-document coverage. Full explicit attachments are transmitted only in the selected request. The interface discloses the scope and missing sources.

## Storage and compatibility

Conversation and attachment records share the existing IndexedDB transaction domain, but are excluded from the study library. Legacy saved chats are migrated without truncation; already unavailable attachments from older versions cannot be reconstructed. A user message is saved before the request starts. Interrupted requests remain visible and retryable.

The v2 backup format exports assistant records alongside study data; v1 backups can still be imported. Older versions cannot restore a v2 backup. Selective merge preserves current data, creates a separate imported conversation when the same conversation has diverged, and does not overwrite matching attachments. Keys in the Android credential vault are not exported. Full replacement requires an explicit choice.

## Testing

Source tests cover data migration, budgeted context retrieval, schema validation, model adapters, usage parsing, and adaptive subject history. Browser integration tests mock providers and exercise conversation persistence, source references, streaming, cancellation, confirmed actions, and backup. Real-device speech services and live API compatibility require testing with a user's own model and key.
