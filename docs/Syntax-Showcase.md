---
title: Leafmark Syntax Showcase
author: Leafmark
tags: [markdown, preview, test]
date: 2026-11-28
draft: false
---

# Leafmark Syntax Showcase

[[toc]]

This file exercises **everything** Leafmark renders. Open it with the app and compare it with any other viewer. Text can be *italic*, **bold**, ***both***, ~~struck~~, ==highlighted==, `inline code`, <kbd>⌘</kbd> + <kbd>K</kbd>, H<sub>2</sub>O and E = mc<sup>2</sup>. Emoji shortcodes work too :rocket: :sparkles: :white_check_mark:.

Autolinks: https://example.com and <https://commonmark.org>. A [regular link](https://example.com "Title"), a [reference link][ref], a [link to a heading](#tables), and a wiki link [[Another Note|to another note]].

[ref]: https://spec.commonmark.org

## Headings

### Third level
#### Fourth level
##### Fifth level
###### Sixth level

Setext heading
--------------

## Lists

- Unordered item
- Another item
  - Nested item
    - Deeper item
1. Ordered item
2. Second item
   1. Nested ordered
   2. Another

### Task list

- [x] Write the renderer
- [x] Support diagrams
- [ ] Ship it
  - [ ] Nested task

## Callouts

> [!NOTE]
> Useful information that users should know, even when skimming.

> [!TIP]
> Helpful advice for doing things better.

> [!IMPORTANT]
> Key information users need to know.

> [!WARNING]
> Urgent info that needs immediate attention.

> [!CAUTION]
> Advises about risks or negative outcomes.

> [!info]- A folded Obsidian-style callout
> Click the title to expand. It supports **Markdown** inside.

> A plain blockquote.
>
> > Nested quote.

## Code

```swift
import SwiftUI

struct Greeting: View {
    let name: String
    var body: some View {
        Text("Hello, \(name)!") // comment
            .font(.title)
    }
}
```

```typescript
interface User { id: number; name: string }
export async function load(id: number): Promise<User> {
  const res = await fetch(`/api/users/${id}`);
  return res.json();
}
```

```diff
- removed line
+ added line
  unchanged
```

```bash
brew install --cask leafmark && echo "done"
```

    Indented code block
    stays plain.

```
Fenced block without a language.
```

## Tables

| Feature        | Status | Notes                       |
|:---------------|:------:|----------------------------:|
| Tables         | ✅     | alignment left/center/right |
| Math           | ✅     | KaTeX                       |
| Diagrams       | ✅     | Mermaid                     |
| `inline` code  | ✅     | **formatting** in cells     |

## Math

Inline math like $E = mc^2$, $\alpha + \beta = \gamma$ and GitHub's $`\sqrt{x}`$ syntax. Prices like $5 and $10 stay as text.

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

\[
\mathbf{A} = \begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}
\]

```math
\sum_{n=1}^{\infty} \frac{1}{n^2} = \frac{\pi^2}{6}
```

Chemistry: $\ce{2H2 + O2 -> 2H2O}$

## Diagrams

```mermaid
flowchart LR
    A[Open .md file] --> B{Has diagrams?}
    B -- Yes --> C[Render with Mermaid]
    B -- No --> D[Render Markdown]
    C --> E[Show preview]
    D --> E
```

```mermaid
sequenceDiagram
    participant U as User
    participant A as Leafmark
    U->>A: Open README.md
    A-->>U: Rendered preview
    U->>A: Edit text
    A-->>U: Live update
```

```mermaid
pie title File types
    "Markdown" : 60
    "Images" : 25
    "Other" : 15
```

```mermaid
gantt
    title Release plan
    dateFormat YYYY-MM-DD
    section Build
    Renderer :done, 2026-11-01, 10d
    App      :active, 2026-11-11, 12d
    section Ship
    Release  :2026-11-25, 5d
```

```mermaid
classDiagram
    class Document {
        +String text
        +save()
    }
    class Preview {
        +render(text)
    }
    Document --> Preview
```

```mermaid
stateDiagram-v2
    [*] --> Viewing
    Viewing --> Editing : ⌘2
    Editing --> Viewing : ⌘1
```

```mermaid
erDiagram
    AUTHOR ||--o{ NOTE : writes
    NOTE }o--o{ TAG : has
```

```mermaid
flowchart TD
    A --> B --> 
```

## Footnotes

Here is a footnote reference[^1] and another one[^note].

[^1]: The first footnote.
[^note]: A named footnote with **formatting**
    and a second indented line.

## HTML

<details>
<summary>Click to expand</summary>

Hidden content with **Markdown** inside.

</details>

<p align="center">Centered paragraph via HTML.</p>

<script>alert('scripts are removed')</script>

## Images

![Placeholder](data:image/svg+xml,%3Csvg%20xmlns%3D%27http%3A//www.w3.org/2000/svg%27%20width%3D%27320%27%20height%3D%2780%27%3E%3Crect%20width%3D%27320%27%20height%3D%2780%27%20rx%3D%2710%27%20fill%3D%27%230d7a5f%27/%3E%3Ctext%20x%3D%27160%27%20y%3D%2748%27%20font-size%3D%2722%27%20text-anchor%3D%27middle%27%20fill%3D%27white%27%20font-family%3D%27sans-serif%27%3Eimage%3C/text%3E%3C/svg%3E)

---

That's everything. Line one  
line two (hard break).
