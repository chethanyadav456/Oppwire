---
layout: ../../layouts/Docs.astro
title: Images and video
description: Reading text in images, captions and speech.
---

# Images and video

Settings are under **Media reading** in **AI Settings**.

## Images

Tesseract reads text in post images on your machine. You can choose an AI provider instead, or use it only when Tesseract finds little. With a cloud provider, images are sent to it.

While the provider is down, unreachable or does not have the model, posts that need it wait. If a post's image cannot be downloaded or the provider rejects it, and there is no other text to keep, Oppwire tries once more 5 minutes later, then stops trying that post. Choose a model that can read images, because a rejection from one that cannot counts in the same way.

## Video

- **YouTube captions** are used when available.
- **Speech** is otherwise transcribed on your machine with faster-whisper, for videos up to 15 minutes. The model is downloaded the first time. It can be slow.

## Browser cookies

Some videos only load when signed in. You can let Oppwire retry those with your browser's login. It does not store the cookies, but the platform may flag your account. This is off by default.
