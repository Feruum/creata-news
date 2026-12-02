# Profile onboarding and media entry points

- First-run readers: add the first step “Name and language” (three explicit locales), keep existing interests/stage steps, save identity together with onboarding preferences using the existing account PATCH, and switch localized route only after saving. Preserve existing skip and edit-interests semantics; editing interests must not overwrite identity.
- Profile: remove redundant single-section jump in P0 and rename “About you” to “Name and language”; keep name/language editable. For a blank cover and for the avatar surface itself, provide native accessible buttons opening the existing file inputs; keep the current upload/validation/remove flow.
- Validate payloads, locale switching, skip/retry, mobile, keyboard and native file chooser with browser-intercepted accounts. Do not modify the reader's actual account or the API schema.

Verified: 76 web unit tests passed; production build and TypeScript passed. Seven Chromium scenarios passed both in the isolated preview and on the updated public preview at port 3302, using intercepted account/media requests. Checked the 320px modal, localized route switch, native upload pickers, retry, skip, and existing media behavior. No actual reader profile was modified.
