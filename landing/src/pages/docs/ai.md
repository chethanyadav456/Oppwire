---
layout: ../../layouts/Docs.astro
title: Classifier and AI
description: The in-house classifier and optional AI providers.
---

# Classifier and AI

## In-house classifier

It always runs, on your machine. It combines keyword rules with a multilingual embedding model (multilingual-e5-small, about 120 MB, downloaded on first run).

It learns from you: correct a category and it remembers. After you have kept and dismissed five posts each, it also moves similar posts up or down a step.

The offline classifier reads English dates like `12 March 2027` and `Mar 12, 2027` at midnight UTC. ISO dates take priority. For `12 March` without a year, it uses the year of the post, advancing one year if the date has already passed. Without a post date, it skips dates that have no year.

## Optional providers

AI providers are off by default. Choose one in **AI Settings**.

| Provider | Needs | Post text leaves your machine |
| --- | --- | --- |
| Off | nothing | No |
| Ollama | a local model server | No, with the default local address |
| Claude subscription | Claude Code CLI, signed in | Yes |
| Anthropic API key | your key | Yes |
| Gemini API key | your key | Yes |
| OpenRouter | your key | Yes, to OpenRouter and the model's host |
| OpenAI-compatible | a base URL, model and key | Yes, unless the server is yours |

OpenRouter starts on `openrouter/auto`, which picks a model for you and bills at that model's price. Set a specific model to control cost.

API keys are stored in your operating system's keychain.

If the provider test says "invalid model list", the server answered but Oppwire could not read its models. Check that the base URL points to the API itself. OpenAI-compatible servers must return a `data` array at `/models`, with an `id` for each model. Ollama must return a `models` array at `/api/tags`, with a `name` for each model. Oppwire skips the test batch until this is fixed.

## Controlling use

Only posts at or above the **priority threshold** are sent. You can also set the batch size and a limit on requests per hour.
