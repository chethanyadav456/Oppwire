---
layout: ../../layouts/Docs.astro
title: Privacy and data
description: What stays on your machine and what does not.
---

# Privacy and data

There is no Oppwire server and no account. The backend listens on `127.0.0.1` only and accepts requests only from the app and paired browsers.

## Where data lives

In the `.oppwire` folder in your home directory, mainly the `oppwire.db` SQLite database. The database is not encrypted by Oppwire. To erase your posts, quit the app and delete that folder. Remove saved API keys in **AI Settings** first, because they live in the system keychain.

Your logged-in sessions stay in your own browser.

## What does use the network

- Classifier and speech models are downloaded from Hugging Face the first time they are needed. Your posts are not sent with them.
- Reading video captions and audio contacts the video platform.
- Opportunity collection contacts the public listing endpoints on Devfolio, Unstop and Luma. It sends no account cookies or Oppwire data.
- A released build asks GitHub at start whether there is a newer version. It installs nothing until you click.
- A hosted AI provider, if you turn one on, receives post text, and images if you choose it as the image reader.

## Responsible use

Collecting data from social platforms may conflict with their terms of service. Oppwire is for personal use on your own account. You are responsible for how you use it.
