## Context

A new call to getUserMedia may trigger another prompt. The previous reader stopped the video track after every result, then the atlas replaced the iframe. A saved preference cannot confer a browser permission.

## Decisions

- The top-level page acquires a video-only stream for its same-origin scanner on a button press. The iframe has a private interface on its element. Cross-frame messages contain only the existing confirmed GTIN.
- Keep the stream disabled on pause. The reader releases its video element and decoder. Show the pause in the sticky header and make a new scan an explicit action. Discard the stream when the device or torch state makes pausing unsuitable.
- A one-minute timer and a deadline check bound reuse. Closing the page, hiding it, Telegram deactivation and explicit stop release tracks. A late permission grant cannot replace a newer request. Standalone and Rails readers retain their shutdown behavior.
- Keep Telegram credentials outside both the source and build. Separate a persistent chat menu from a temporary command responder. Check the bot identity and skip any configured webhook. Restrict command processing to new direct requests. Share web links until the bot has a Main Mini App.

## Verification

Playwright decodes a real Data Matrix image from a canvas stream and counts requests across frame replacement. Additional tests cover stop, background, denied and delayed grants, lost sources, pause duration, private command eligibility and build isolation. Physical permission dialogs depend on the host client.
