# Product landing pages / 产品主页

The portfolio at jrtx.site is an independent developer's collection, not a shop. Preserve apps, libraries, writing and their technical identity. A product site is its own front door; show what a visitor can do before how it is built.

主站完整展示独立开发作品（应用、框架、库、文章和书籍）。产品站独立介绍产品价值，先讲用户任务，再讲实现方式。统一结构，不统一产品性格。

## Choose the page by audience / 按受众选择

| Surface | First screen | Evidence | Primary action |
| --- | --- | --- | --- |
| Consumer app / 日常应用 | One recognizable problem and outcome | Real UI or labeled concept | Verified download or preview |
| Engineering tool / 工程工具 | Input, task, observable result | Real fixture or labeled simulation, limits | Try a verified workflow or guide |
| Framework / 框架与库 | What can be built and why this library | Runnable minimal example; architecture later | Install or quickstart |
| Hosted service / 托管服务 | Outcome and actual offer or availability | Genuine workflow; prerequisites | Start, or verified purchase if authorized |
| Publication / 出版 | Topic, reader and editorial value | Sample issue, provenance | Read or subscribe if available |

## Common components / 公共组件

Keep theme, navigation, localization, layout, focus, buttons, download resolution, and footer in the kit. New opt-in primitives: kit-story (two-column story with mobile stacking), kit-showcase (semantic figure with evidence caption), kit-facts (short accessible definition list). Product-specific imagery, copy, prices, release claims and domain logic stay in the product repo. Do not add another framework or a runtime network dependency.

公共层只管理布局、主题、交互、下载和证据展示形式。每个产品拥有自己的截图、文案、价格、平台和实际能力。不要把商业规则或产品内部实现抽象到组件库。

Example structure (replace every placeholder, localize leaf text and alt attributes according to the product's i18n implementation; omit the figure if evidence is missing):

```html
<section class="kit-section kit-section--tight" aria-labelledby="story-title">
  <div class="kit-container kit-story">
    <div>
      <h2 class="kit-h2" id="story-title">A concrete user outcome</h2>
      <p class="kit-lead">What goes in, what the user does, what comes out.</p>
    </div>
    <figure class="kit-showcase">
      <div class="kit-showcase-media">
        <img src="reviewed-local-asset.webp" width="1200" height="800"
             alt="Describe the actual result shown" loading="lazy">
      </div>
      <figcaption>Actual build and platform, or clearly labeled conceptual illustration.</figcaption>
    </figure>
  </div>
</section>
<dl class="kit-facts">
  <div><dt>Availability</dt><dd>Verified scope or preview status</dd></div>
  <div><dt>Data</dt><dd>Actual storage and transmission behavior</dd></div>
</dl>
```

## Acceptance / 验收

- One outcome, one primary action and real availability in the first viewport.
- Real evidence in the first two scrolls; no fabricated screenshots or testimonials.
- Three or fewer core use cases before optional technical details; move exhaustive instructions into guides.
- Preserve links, existing language/theme storage keys, exact releases, offer limits and source licensing.
- Check both languages, themes, 320/375/768/1440 px, 200% zoom, keyboard, reduced motion, asset/CTA links and deployed URL. Verify artifact and offer claims with the owning repo before publishing.
- Roll out kit versions with consumer PRs; do not merge the new version until canary checks and downstream synchronization are coordinated.

See the main site's PRODUCT-STANDARD, PUBLIC-PRESENTATION and VISUAL-SHOWCASE policies. This is a presentation pattern, not proof that a product or release is ready.


## Shared navigation contract / 公共导航契约

The website chrome uses the kit template, not each product's form control reset: one `.kit-icon-btn.kit-theme-toggle`, 34 × 34 CSS pixels, 9 px radius, and exactly one visible 17 × 17 icon in a 20 × 20 SVG viewBox (sun in light, moon in dark). The accessible pressed state tracks the current theme; the button changes theme on click and Enter, and the per-site stored/system preference persists across pages. Keep the geometry, icons and behavior identical on public subpages. Product forms may retain their own input sizes; do not override kit controls with broad button rules. The family browser audit checks actual computed geometry, icon visibility and pressed state, not just asset hashes. Existing legacy consumers may carry icon-visibility compatibility rules until the next shared distribution moves those rules into family.css.

官网导航统一使用模板中的亮暗主题控件（34 × 34、9px 圆角、17px 线性 SVG，浅色太阳、深色月亮）。表单控件的产品样式不能覆盖导航；主题状态、键盘操作及跨页记忆必须一致。浏览器验收核对实际尺寸与图标，不只检查 CSS 哈希。

The language selector is a disclosure: Enter/Space opens it, Tab visits the visible choices, Escape and selection return focus to its trigger, and outside clicks or focus leaving the disclosure close it with `aria-expanded=false`. Hidden choices must not remain in the tab order. / 语言菜单支持 Enter/Space、Tab、Esc，选择或 Esc 后恢复焦点，外部点击或焦点移出时同步收起和无障碍状态。
