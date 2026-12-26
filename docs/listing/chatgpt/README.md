# Listing the app in ChatGPT's plugin directory

One click in ChatGPT exists only for plugins listed in the directory. Everything here is prepared; only the owner can submit it. Requirements: https://developers.openai.com/apps-sdk/deploy/submission (checked 2026-12-26).

## Before submitting

1. Verify your identity (individual or business) in the OpenAI Platform organisation settings.
2. Publish terms of use at `/terms` (draft: `terms-draft.md`; the page does not exist yet) or change `termsOfServiceURL` in `plugin.json`.
3. Check that `supportURL` (GitHub issues) is where you want to get support requests.
4. Create a reviewer account on the live site with made-up statements only. It must work with email and password, with no code by email or SMS. Enter its login in the portal, never in these files.
5. Record a short video that runs the test cases from `plugin.json`.

## Submitting

1. ZIP the contents of this folder except `README.md` and `terms-draft.md`, with `plugin.json` at the root.
2. Upload it in the portal. It shows a domain token: set it as the `OPENAI_APPS_CHALLENGE` variable on the server, which then answers at `/.well-known/openai-apps-challenge`.
3. Connect the MCP server there (OAuth with dynamic client registration, already supported), add the reviewer login and submit.

## After approval

Set `CHATGPT_PLUGIN_URL` to the plugin's page (`https://chatgpt.com/plugins/...`). The Connect page's ChatGPT card then becomes a single "Add to ChatGPT" button.
