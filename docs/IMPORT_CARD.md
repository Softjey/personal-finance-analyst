# Statement import in an assistant chat

The review of an import happens in the chat, on a card: a question, then what will be added, then done.
The same component (`components/import-card`) runs in the app's own chat and, bundled by
`npm run build:mcp-view`, as an MCP app (`ui://my-finance/import.html`) inside an assistant.

## Tools

| Tool | Seen by | What it does |
| --- | --- | --- |
| `show_import` | model | Shows the card. Its text carries the same question (with the draft edits of each answer) or the counts, for clients that draw nothing. |
| `import_view` | card only | The card's data, with the rows. The model never gets the rows through it. |
| `import_action` | card only | Answer, confirm, discard, undo, remember what is filtered. |

"Card only" is `_meta.ui.visibility: ["app"]`; the built-in chat leaves these out and uses
`/api/import/card` instead.

- Nothing is saved without a press on the card (or, without a card, `finish_import` after the person
  says yes). Confirming carries the revision the card showed; a draft that moved on is refused.
- A card made for an older revision collapses to "updated below". It learns this by reading the draft
  again (every 8 s while visible, and on focus).
- Questions (`lib/import/chat/questions.ts`): how a file reads, which account, what a large transfer to
  or from a person was. Repeated rows, transfers with a matching other side and accounts that share rows
  are decided without asking (`decide.ts`).
- A row left out is not listed on the card, so doubt keeps it in: a saved operation of another day counts
  as the same one only when the new statement reaches that day, and two different counterparties never do.
  A decision made without the person lapses when the row stops repeating that operation (the account
  changed, the earlier import was undone).
- What is filtered on the card goes to the model with `ui/update-model-context` and is also stored on the
  draft, so `update_import_draft {type: "selection"}` works where the host does not pass context on.

## Attached files

| Client | How a file gets in |
| --- | --- |
| ChatGPT | `upload_files.attachments`, declared in `_meta["openai/fileParams"]`; the server downloads from OpenAI's file hosts only (`FILE_DOWNLOAD_HOSTS` adds more). |
| Claude | Its file transfer extension works only for connectors added from the Connectors Directory and needs MCP 2026-07-28, so it is not used. The assistant sends the content, reads rows itself (`add_import_transactions`), or asks for a one-time upload link. |
| Terminal agents | The one-time link with `curl`. |

`import_drafts.client` records the assistant that started an import; NULL means it was uploaded in the app.
`listImports` returns it as `client`.

## Not verified

Nothing here has been run inside real Claude or ChatGPT: that needs a public https address. To check:
the card draws and resizes; its buttons reach the server; whether `ui/update-model-context` reaches the
model ([an open report](https://github.com/anthropics/claude-ai-mcp/issues/826) says Claude Desktop
sometimes drops it); the host of ChatGPT's `download_url`; what each passes for an attached file, per format.
