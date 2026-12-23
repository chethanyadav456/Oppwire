---
layout: ../../layouts/Docs.astro
title: Introduction
description: What Oppwire is and how it works.
---

# Introduction

Oppwire is a self-hosted desktop app that reads the posts you scroll past on your own social feeds, together with public listings from opportunity sites, and turns them into a ranked list of events, opportunities and new ideas.

It only informs. It never applies, posts, follows or messages for you.

## How it works

1. **Collect.** A browser extension reads posts on Instagram, LinkedIn, X and YouTube and sends them to the app on your machine. The backend also reads public listings from Devfolio, Unstop and Luma.
2. **Read media.** Text in images, YouTube captions and speech in videos become searchable text.
3. **Classify.** Each post is an opportunity, event, concept, news or noise.
4. **Rank.** A priority from 1 to 5 puts urgent and relevant posts first.

## The parts

| Part | What it does |
| --- | --- |
| Desktop app | Today, Feed, Calendar, custom feeds, Sources, AI Settings and Preferences screens |
| Local backend | Stores and classifies posts, listens on `127.0.0.1` only |
| Browser extension | Collects social posts and queues them while the app is closed |

## Next

[Get started](getting-started/), or read [what stays on your machine](privacy/) first.
