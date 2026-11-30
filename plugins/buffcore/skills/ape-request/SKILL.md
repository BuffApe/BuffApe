---
name: ape-request
description: "File a request to BuffCore when configuration, hooks, slots or theme tokens cannot express what a product needs."
---

# Request something from BuffCore

A product never edits BuffCore. When configuration, registration, hooks, slots or theme tokens can't express a need, file a request: a GitHub Issue labeled `request` and `product:<name>` in the BuffCore repository, or a Markdown file in `../BuffCore/requests/` until it is on GitHub.

```
Title: <capability, in a few words>
Product: <name>
Need: <what the product must do>
Why: <user or business reason>
Proposed shape: <configuration, hook, slot, new module, or change; or "unsure">
Urgency: blocking <milestone> | next milestone | nice to have
Workaround today: <none | temporary patch link>
```

Until it ships in a tag, build what you can in the product, behind the extension points.
