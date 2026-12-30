# Blog (mimoia.com/blog)

Public articles on mimoia.com (PRO-92). Each article is a Markdown file in the repo; there is no CMS, no editor and no comments. Only articles marked `publicado: true` exist for visitors. Publishing an article is an external action (L3 in Mimoia HQ): Miguel approves it, then a session flips `publicado` to `true`, commits and the web is redeployed.

## User Capabilities

- Visitors open **`/blog`** from the "Blog" link in the public footer (landing and every public page). The page uses the editorial skin (cream `#FAF6EE`, Fraunces, `text-editorial-xl` headline «El *blog*.») and lists the published articles, newest first: photo (`aspect-[4/3]`, `rounded-[24px]`), eyebrow with date («14 de octubre de 2026») and author, Fraunces title and summary. One column on a phone, two at `md+`, on the public grid (title on the logo's x, see [Design System](./design-system.md) → Layout).
- With no published article, `/blog` shows «Pronto, los primeros artículos.» and a "Únete a la lista de espera" pill (`/?ref=blog#lista-de-espera`).
- **`/blog/<slug>`** shows one published article in a 720 px reading column, left-aligned on the public grid: "← Blog" back link, eyebrow (date · author), Fraunces `<h1>` title, Cormorant italic summary, hero photo (`aspect-[16/10]`), then the body. It ends with a **waitlist call** (`BlogWaitlistCta`, `data-testid="blog-cta"`): sand card, «Tu semana de comidas, *ya pensada*.», and the ink pill "Únete a la lista de espera" → `/?ref=blog#lista-de-espera`, so the waitlist records `ref=blog` (see [Waitlist](./waitlist.md)).
- An unknown slug or an article with `publicado: false` answers **404**.
- Mimo's floating button is hidden on the blog (public pages); the public navbar and the common footer frame every blog page.

## Writing an article

- File: `apps/web/content/blog/<slug>.md`. The slug is the file name: lowercase letters, digits and hyphens (`decidir-la-cena-cansa-mas-que-cocinarla`).
- Header (all fields required; values may be quoted):
  ```
  ---
  titulo: Decidir la cena cansa más que cocinarla
  fecha: 2026-10-14          # AAAA-MM-DD
  autor: Miguel Martín
  resumen: Una o dos frases: el listado, la meta description y Open Graph.
  imagen: /landing/step-02.jpg   # path under apps/web/public or an https URL
  publicado: false           # true | false
  ---
  ```
- Body Markdown subset: `##` / `###` headings (a `#` in the body becomes `<h2>`: the page `<h1>` is the title), paragraphs, `-` and `1.` lists, `>` quotes, `---` rules, `![alt](src)` images (`/…` or `https://…` only), and inline **bold**, *italic*, `code` and `[links](url)` (site paths, `#`, `https://`, `http://`, `mailto:`; external links open in a new tab with `rel="noopener noreferrer"`). Anything else, raw HTML included, is shown as text — the page renders parsed tokens as React elements, never HTML.
- A bad header (missing field, date not `AAAA-MM-DD`, `publicado` not `true`/`false`, image not `/` or `https://`) or a bad file name **throws**: the build and the unit test fail instead of the article silently vanishing.
- The cover (`imagen`) is its own photo: never one used in the body, not even a crop of it. The listing card and the hero already show it right above the text, so a repeat reads twice in a row.
- Copy follows the claims guide: no health claims (guarded by `publicHealthClaims.test.ts`, which scans every article, published or not, and `components/blog/`), brand Mimoia (`brandName.test.ts`). Never copy text from `kb/`.
- The repo ships one **example article, unpublished**: `decidir-la-cena-cansa-mas-que-cocinarla.md`.
- **Unpublished on 2026-12-10** (brand refocus: Mimoia no longer sells cooking as a hobby), so today **no article is published** and `/blog` shows the empty state («Pronto, los primeros artículos.» + the sign-up/waitlist call); the footer still links to it. `la-cocina-sera-nuestro-refugio.md` (2026-10-19, by Miguel; photos in `apps/web/public/blog/`: the cover `refugio-pan-portada.jpg`, hands breaking a loaf, generated with gpt-image-2 (D-090) and chosen by Miguel the same day so it does not repeat the inline photo `origen-panel-cocina.jpg`, the real reward chart; the waitlist link carries `?ref=articulo-refugio`). Its line «Vamos dejando entrar a los hogares por tandas» must change on 2026-11-16, when sign-up opens (MKT-30).

## SEO

- Each page sets its own metadata (Next `metadata` / `generateMetadata`, `metadataBase` = `SITE_URL` `https://mimoia.com`): `<title>` («Blog · Mimoia», «<titulo> · Mimoia»), description (`resumen`), canonical (`https://mimoia.com/blog[/slug]`), Open Graph (`og:type` website/article, title, description, image, `article:published_time`, author). The root layout skips its default `<title>`/description on `/blog*` (`hasOwnMetadata` in `lib/pageHead.ts`) so they are not duplicated.
- **SEO del sitio** (Search Console, 2026-12-16; `lib/pageHead.ts`): the public pages without Next metadata get their own `<title>` and a canonical without the query from the root layout — `/` («Mimoia — Tu semana de comidas, ya pensada», canonical `https://mimoia.com/`, so `/?ref=…` is the same page), `/como-funciona`, `/terminos` («Términos y condiciones · Mimoia»), `/privacidad`, `/aviso-legal`. `/precios` and `/receta-del-dia` set their own (one `<title>` each, no longer the default one too). The sign-in forms (`/login`, `/register`, `/recuperar`, `/reset`, `/confirmar-correo`) carry `noindex`. The home also carries a `schema.org` `WebSite` + `Organization` JSON-LD (`siteJsonLd`: name «Mimoia», `https://mimoia.com/`, logo `/icons/icon-512.png`), from which Google takes the site's name and logo in its results. **Only mimoia.com goes to search engines**: any other host (staging, the `*.up.railway.app` addresses) answers every page with `X-Robots-Tag: noindex, nofollow` (`NOINDEX_OTHER_HOSTS` in `lib/robots.ts`, `headers()` in `next.config.ts`).
- **`/sitemap.xml`** (`app/sitemap.ts`, new with the blog) lists the public pages (`/`, `/como-funciona`, `/precios`, `/recipes`, `/receta-del-dia`, `/blog`, `/privacidad`, `/terminos`, `/aviso-legal`) and every published article with `lastmod` = `fecha`; also `/recipes` and the published catalogue recipes but the book ones (PRO-1077, see [Recipes](./recipes.md) → «SEO de la ficha»).

## Constraints

- Static: `/blog` and the published articles are pre-rendered at build time (`generateStaticParams`, `dynamicParams = false`). Publishing or unpublishing needs a commit + redeploy of `ona-web`. The Markdown files are also traced into the standalone build (`outputFileTracingIncludes` in `next.config.ts`).
- Test hook: outside production (`NODE_ENV !== 'production'`), or in a build with `E2E_WEB_BUILD=1`, `BLOG_CONTENT_DIR` points the loader at another folder. The e2e web (`scripts/boot-built-web.sh`, a build since PRO-398; `next dev` in `scripts/test-e2e.sh`) runs with `BLOG_CONTENT_DIR` at `e2e/fixtures/blog` (one published and one unpublished fixture), so the suite reads a published article without publishing anything real. A deployed build ignores it (neither variable is set there).
- Staging shows the same articles as production (same files, same rule): with only the example article in the repo, `/blog` on staging shows the empty state.

## Known limitations

- No categories, tags, pagination, RSS, search, comments or author pages.
- **`/robots.txt`** (`app/robots.ts`, rules in `lib/robots.ts`, PRO-1077) lets every crawler in but the private or account zones (admin, profile, menu, shopping, compra, onboarding, personal links `/c/`, `/i/`, `/n/`, `/entrar/`, `/lista/`, `/newsletter/`, `/recipes/new` and recipe edit) and points to `https://mimoia.com/sitemap.xml`. The sign-in forms are open on purpose: blocked, Google indexed them without reading their `noindex`. mimoia.com is verified in Search Console as a domain property (it also covers `hq.mimoia.com`, which Caddy serves with `X-Robots-Tag: noindex`). Pages without their own metadata carry the default description from the landing («No hace falta saber cocinar para comer bien en casa…», `SITE_DESCRIPTION` in `lib/site.ts`, no health claims). Tests: `robots.test.ts`.
- No scheduled publishing: `fecha` is only the date shown; an article is live as soon as `publicado: true` is deployed.
- Images are plain `<img>` (no optimizer, see `next.config.ts`); keep them reasonably sized.

## Related specs

- [Waitlist](./waitlist.md) — `?ref=blog` attribution of the CTA.
- [Design System](./design-system.md) — editorial skin, public footer.

## Source

- [apps/web/src/app/(public)/blog/page.tsx](../apps/web/src/app/(public)/blog/page.tsx) — listing
- [apps/web/src/app/(public)/blog/[slug]/page.tsx](../apps/web/src/app/(public)/blog/[slug]/page.tsx) — article + metadata
- [apps/web/src/app/sitemap.ts](../apps/web/src/app/sitemap.ts)
- [apps/web/src/app/robots.ts](../apps/web/src/app/robots.ts), [apps/web/src/lib/robots.ts](../apps/web/src/lib/robots.ts)
- [apps/web/src/lib/blog/markdown.ts](../apps/web/src/lib/blog/markdown.ts) — header + Markdown parser (pure)
- [apps/web/src/lib/blog/posts.ts](../apps/web/src/lib/blog/posts.ts) — fs loader, `BLOG_CONTENT_DIR`
- [apps/web/src/lib/site.ts](../apps/web/src/lib/site.ts) — `SITE_URL`
- [apps/web/src/components/blog/](../apps/web/src/components/blog/) — `BlogBody`, `BlogWaitlistCta`
- [apps/web/content/blog/](../apps/web/content/blog/) — the articles
- [apps/web/src/components/shared/Footer.tsx](../apps/web/src/components/shared/Footer.tsx) — "Blog" link
- [apps/web/src/app/layout.tsx](../apps/web/src/app/layout.tsx) — public route + `hasOwnMetadata`
- Tests: [apps/api/src/tests/blogMarkdown.test.ts](../apps/api/src/tests/blogMarkdown.test.ts), [apps/web/e2e/blog.spec.ts](../apps/web/e2e/blog.spec.ts) (+ `e2e/fixtures/blog/`)
