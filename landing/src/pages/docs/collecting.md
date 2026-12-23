---
layout: ../../layouts/Docs.astro
title: Collecting posts
description: How Oppwire collects social posts and public opportunity listings.
---

# Collecting posts

## Social feeds

Instagram, LinkedIn, X and YouTube are read by the browser extension. Turn each one on or off under **Sites** in the extension popup.

The extension reads posts on pages you open. While you browse normally it never clicks or navigates.

## Opportunity sites

The local backend reads currently open or upcoming public listings from Devfolio, Unstop and Luma. It uses their public JSON endpoints without accounts, cookies or browser automation.

- **Devfolio** contributes open and upcoming hackathons.
- **Unstop** contributes jobs, internships, hackathons, competitions, workshops and quizzes.
- **Luma** contributes public events. Luma discovery is geographic, so collection uses your network location and any curated places you choose.

Collection runs every 6 hours by default. In **Sources & Sync** you can turn collection off, change the interval, enable each site separately or sync one site by hand. The first Unstop scan is a full scan and can take several minutes. Later scans are incremental, with a full refresh once a day to catch edits.

## When the app is closed

Social posts wait in a queue inside the browser and are sent when the app is back. The queue holds up to 10,000 posts, after which the oldest are dropped. **Flush now** sends it immediately.

Opportunity-site collection runs only while the desktop backend is running. The next scheduled collection happens after the app starts again.

## Custom feeds

Use the plus button beside **Custom feeds** in the sidebar to make a dedicated view, such as Hackathons or Events. A custom feed can filter by source, category, structured kind, text and whether the item has a deadline or start time.

Open a feed's editor to rename it, change its icon, reorder it or delete it. Feed definitions are stored by the local backend.

## Auto-Scroll

Auto-Scroll is off until you enable it. It opens its own window and scrolls the social feeds you pick, until it reaches the number of posts you set for each.

- Choose a speed: slow, normal or fast.
- Run it when the browser starts, or every few hours.
- It pauses when you use that window and stops at a login wall or captcha.

> Automated scrolling may break a platform's terms and could get your account restricted. Check the terms before you turn it on.
