# Idea: AI-powered file import

> Not built. This is the original feature spec from 2026, written for the first Go-based design of WealthTrack. The app now has a Node/TypeScript server and a Vue frontend, and it already imports N26 and Trade Republic CSV files locally. Treat the paths, file names and model lists below as historical; keep the flow (upload, LLM extraction, review table, confirm) and the security rules if this is ever built.

# Overview

This feature allows the user to upload financial export files (CSV, PDF, JSON) from broker or bank apps, and have a configured LLM parse them into WealthTrack data point candidates. The user then reviews and confirms before anything is saved.

All LLM calls happen server-side (Go backend). API keys are stored in <code>database.json</code> and never returned to the frontend unmasked. The system supports Anthropic, OpenAI, and any OpenAI-compatible self-hosted endpoint.

> **Handoff note for Claude Code:** This is an addendum to the main WealthTrack implementation plan. Build this after the core app (tasks 1–10) is complete.

---

# New Sections in database.json

Add a top-level <code>llm_settings</code> key to <code>database.yaml</code>:

```yaml
categories: []
assets: []
data_points: []
llm_settings:
  provider: anthropic
  anthropic_api_key: ""
  anthropic_model: claude-sonnet-4-20250514
  openai_api_key: ""
  openai_model: gpt-4o
  custom_endpoint: ""
  custom_model: ""
  custom_api_key: ""
```

| Field | Type | Notes |
| --- | --- | --- |
| provider | string | <code>anthropic</code> \\ |
| anthropic\_api\_key | string | Stored plaintext (self-hosted, single user, acceptable threat model) |
| anthropic\_model | string | See model list below |
| openai\_api\_key | string | Stored plaintext |
| openai\_model | string | See model list below |
| custom\_endpoint | string | Full base URL, e.g. <code>http://localhost:11434/v1</code> |
| custom\_model | string | Model name to pass in the request, e.g. <code>llama3.2</code> |
| custom\_api\_key | string | Optional. Required by some self-hosted setups (e.g. LM Studio) |

**Seeded default:** <code>llm_settings</code> is written with empty strings and <code>provider: anthropic</code> when <code>database.yaml</code> is first created.

---

# Supported Models (Hardcoded Lists)

These are used to populate the model selector dropdowns. User can also type a custom value in all cases.

## Anthropic

- <code>claude-opus-4-20250514</code>
- <code>claude-sonnet-4-20250514</code> *(default)*
- <code>claude-haiku-4-5-20251001</code>

## OpenAI

- <code>gpt-4o</code> *(default)*
- <code>gpt-4o-mini</code>
- <code>gpt-4-turbo</code>
- <code>o1</code>
- <code>o3-mini</code>

## Custom

Free-text input only. No dropdown. User types the model name that their self-hosted endpoint expects.

---

# Go Backend: LLM Abstraction Layer

## File location

<code>internal/llm/</code>

```javascript
internal/llm/
├── provider.go       # Interface definition
├── anthropic.go      # Anthropic implementation
├── openai.go         # OpenAI + custom endpoint implementation
└── factory.go        # Build provider from settings
```

## Interface

```go
type Provider interface {
    Complete(ctx context.Context, systemPrompt string, userMessage string) (string, error)
    Name() string
}
```

## Factory

<code>factory.go</code> reads <code>LLMSettings</code> from the store and returns the appropriate <code>Provider</code> implementation. Returns a descriptive error if the required API key is missing.

## Anthropic implementation

- HTTP POST to <code>https://api.anthropic.com/v1/messages</code>
- Headers: <code>x-api-key</code>, <code>anthropic-version: 2023-06-01</code>, <code>content-type: application/json</code>
- Body: <code>{ model, max_tokens: 4096, system, messages: [{role: user, content}] }</code>
- Parse <code>content[0].text</code> from response

## OpenAI implementation

- HTTP POST to <code>https://api.openai.com/v1/chat/completions</code> (or <code>custom_endpoint + /chat/completions</code>)
- Headers: `Authorization: Bearer <key>`, <code>content-type: application/json</code>
- Body: <code>{ model, messages: [{role: system, content}, {role: user, content}] }</code>
- Parse <code>choices[0].message.content</code> from response
- **Custom endpoint reuse:** The OpenAI implementation accepts a base URL override. When <code>provider == custom</code>, pass <code>custom_endpoint</code> as the base URL and <code>custom_api_key</code> as the bearer token. This makes <code>custom</code> a zero-extra-code path since virtually all self-hosted LLMs (Ollama, LM Studio, vLLM, llama.cpp server) expose an OpenAI-compatible API.

---

# File Parsing Pipeline

## Backend file handling

<code>internal/importer/</code>

```javascript
internal/importer/
├── extractor.go    # Text extraction from CSV / PDF / JSON
└── parser.go       # LLM prompt construction + response parsing
```

### Text extraction by file type

| Format | Library | Strategy |
| --- | --- | --- |
| CSV | stdlib <code>encoding/csv</code> | Read all rows, format as a plain text table |
| JSON | stdlib <code>encoding/json</code> | Pretty-print the JSON as-is (truncate if >50KB) |
| PDF | <code>github.com/pdfcpu/pdfcpu</code> | Extract all text pages, concatenate |

Max input text sent to LLM: **32,000 characters**. If the extracted text exceeds this, truncate with a note appended: <code>[File truncated to fit context window]</code>.

### LLM Prompt

**System prompt (static):**

```javascript
You are a financial data extraction assistant. Your job is to extract portfolio or asset value data from financial documents and return structured JSON.

Always respond with ONLY a valid JSON array. No prose, no markdown fences, no explanation.

Each item in the array must follow this schema:
{
  "asset_id": "string or null",
  "asset_name_hint": "string",
  "year_month": "YYYY-MM",
  "value": number,
  "notes": "string"
}

Rules:
- year_month must be in YYYY-MM format
- value is the total value in EUR (or convert if a different currency is obvious)
- asset_id should match one of the known assets provided to you, or null if uncertain
- asset_name_hint is your best guess at a human-readable name for the asset
- notes should be a short description of what the value represents
- If you cannot determine a value with confidence, omit that entry
- If the document has no financial data, return an empty array []
```

**User message (dynamic, constructed per import):**

```javascript
Known assets in this system:
{asset list as JSON}

Known categories:
{category list as JSON}

Document content:
{extracted text}
```

### Response parsing

1. Trim whitespace from LLM response
2. Strip any accidental markdown fences (<code> </code>json <code> / </code> <code> </code>)
3. <code>json.Unmarshal</code> into <code>[]ImportCandidate</code>
4. If parsing fails, return a 422 with the raw LLM response for debugging
5. For each candidate, attempt to resolve <code>asset_id</code> against known assets. If <code>asset_id</code> is null but <code>asset_name_hint</code> fuzzy-matches a known asset name, set it.

---

# New API Endpoints

All under <code>/api/v1/</code>.

## LLM Settings

| Method | Path | Description |
| --- | --- | --- |
| GET | /api/v1/settings/llm | Returns settings. **API keys are masked**: only last 4 chars shown, rest replaced with <code>*</code>. |
| PUT | /api/v1/settings/llm | Full update. If a key field is sent as all-<code>*</code> (unchanged masked value), preserve existing key. |
| POST | /api/v1/settings/llm/test | Send a minimal test prompt to verify the configured provider works. Returns <code>{"ok": true}</code> or <code>{"ok": false, "error": "..."}</code>. |

**Key masking rule:** On GET, transform any non-empty API key string:

- <code>sk-ant-api03-abc123xyz789</code> → <code>********************xyz789</code>
- On PUT, if the received value matches the masked pattern (ends with last 4 chars and contains <code>*</code>), do not overwrite the stored key.

## File Import

| Method | Path | Description |
| --- | --- | --- |
| POST | /api/v1/import/parse | Multipart form upload. Field: <code>file</code>. Returns <code>[]ImportCandidate</code>. |
| POST | /api/v1/import/confirm | Body: <code>{"data_points": [...]}</code>. Saves approved data points. Returns created IDs. |

### ImportCandidate shape (used in both directions)

```json
{
  "asset_id": "sp500-portfolio",
  "asset_name_hint": "S&P 500 ETF",
  "year_month": "2025-02",
  "value": 12500.00,
  "notes": "Trade Republic monthly statement",
  "confidence": "high"
}
```

<code>confidence</code> is set by backend heuristic (not LLM): <code>high</code> if <code>asset_id</code> resolved, <code>medium</code> if name-matched, <code>low</code> if <code>asset_id</code> is still null.

---

# Frontend: New Screen — Settings

Fourth nav item: **Settings** (gear icon).

## Layout

Single page, one card per section.

### Card: LLM Provider

- Provider selector: three radio/pill buttons — **Anthropic**, **OpenAI**, **Custom**
- Below selector, show only the fields relevant to the selected provider:

**Anthropic fields:**

- API Key (password input, shows masked value on load)
- Model (dropdown with hardcoded list + free-text option)

**OpenAI fields:**

- API Key (password input)
- Model (dropdown with hardcoded list + free-text option)

**Custom fields:**

- Endpoint URL (text input, e.g. <code>http://localhost:11434/v1</code>)
- Model (text input)
- API Key (password input, labelled "API Key (optional)")
- **Save** button → PUT /api/v1/settings/llm
- **Test Connection** button → POST /api/v1/settings/llm/test → shows inline success/error banner

---

# Frontend: Import Tab in Admin Panel

Add a fourth tab to Admin: **Import**.

## Step 1: Upload

- Drag-and-drop zone + click-to-browse
- Accept: <code>.csv</code>, <code>.pdf</code>, <code>.json</code>
- Max file size: 10MB (enforced client-side)
- Shows file name + size after selection
- "Parse with AI" button (disabled if no LLM configured)
- If no LLM provider key is set, show inline warning: *"Configure an LLM provider in Settings first."*

## Step 2: Parsing in progress

- Full-width loading state with spinner
- Message: *"Reading file and asking AI to extract data points…"*
- Cancel button (aborts the request)

## Step 3: Review table

Shown after successful parse. Each row is an <code>ImportCandidate</code>.

Columns: **Confidence** · **Asset** · **Month** · **Value (€)** · **Notes** · **Include**

- Confidence: coloured badge (green=high, yellow=medium, red=low)
- Asset: dropdown (all known assets) — pre-filled from <code>asset_id</code>, editable
- Month: text input (YYYY-MM) — editable
- Value: number input — editable
- Notes: text input — editable
- Include: checkbox, default checked for high/medium, unchecked for low confidence

Below table:

- **"Import N data points"** button (N = count of checked rows)
- **"Start over"** button (resets to Step 1)

## Step 4: Success

- Toast: *"X data points imported successfully"*
- Table clears, returns to Step 1

---

# Error States

| Scenario | Behaviour |
| --- | --- |
| No LLM configured | 400: <code>{"error": "No LLM provider configured"}</code> |
| Invalid API key | 401 from upstream forwarded as 502 with message |
| LLM response not valid JSON | 422 with raw response in <code>debug</code> field |
| File type not supported | 400: <code>{"error": "Unsupported file type"}</code> |
| File too large (>10MB) | 413 |
| PDF has no extractable text (scanned image) | 422: <code>{"error": "PDF appears to be a scanned image. Text extraction not supported."}</code> |

---

# Updated Project Structure (additions only)

```javascript
internal/
├── llm/
│   ├── provider.go
│   ├── anthropic.go
│   ├── openai.go
│   └── factory.go
├── importer/
│   ├── extractor.go
│   └── parser.go
└── handlers/
    ├── settings.go      (new)
    └── import.go        (new)

web/src/
├── pages/
│   └── Settings.tsx     (new)
└── components/
    └── admin/
        └── ImportTab.tsx (new)
```

---

# Security Notes

- API keys stored plaintext in <code>database.json</code> on the Docker volume. This is acceptable for a self-hosted, single-household app with no network exposure.
- Never log API keys in Go.
- Never return unmasked API keys from any endpoint.
- The <code>database.json</code> volume should have file permissions <code>600</code> (owner read/write only). Document this in README.

---

# Dependencies to Add

| Dependency | Purpose |
| --- | --- |
| <code>github.com/pdfcpu/pdfcpu</code> | PDF text extraction |

All other functionality uses Go stdlib (<code>net/http</code>, <code>encoding/csv</code>, <code>encoding/json</code>, <code>mime/multipart</code>).

---

# Implementation Order (for Claude Code)

1. Add <code>llm_settings</code> to models + storage (seed on first boot)
2. Build LLM abstraction layer (<code>internal/llm/</code>)
3. Build file text extractor (<code>internal/importer/extractor.go</code>)
4. Build LLM parser + prompt logic (<code>internal/importer/parser.go</code>)
5. Settings API handlers (GET/PUT/test)
6. Import API handlers (parse + confirm)
7. Frontend: Settings page
8. Frontend: Import tab in Admin
