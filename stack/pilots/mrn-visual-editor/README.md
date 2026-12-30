# MRN Visual Editor pilot

This optional plugin is a development prototype. It is deliberately outside the Fleet manifests. Test on isolated Local Hub sites with the MRN base theme, an active child theme, Config Helper, Reusable Block Library and ACF PRO 6.7 or later. The pilot was developed with parent 1.8.2 and ACF PRO 6.8.10. No license or content is bundled.

## Try the editor

In Site Configurations, open **Admin → Content Types → Page editor**. Administrators can choose how new WordPress pages open.

| Mode | Add New Page | Add Visual Page |
| --- | --- | --- |
| Classic (default) | Existing builder | Hidden |
| Hybrid | Existing builder | Gutenberg |
| Visual | Gutenberg | Use Add New Page |

In Hybrid, use **Pages → Add Visual Page**. Open **MRN sections** from the top toolbar using the icon with a wide bar above two squares. If it is unpinned, use the editor options menu. Search by name or browse the illustrated groups. The pilot offers 24 choices when all 21 Stack content layouts and the page introduction are enabled. Two Columns has three starting arrangements. The introduction goes first and is limited to one. Other layouts follow the selected block. The standard Gutenberg inserter also lists the 22 block types.

New cards, collections, media, form and reference sections open in ACF’s expanded editor. Fill out the content and choose **Done** to return to the page. Use **Save draft** to persist your changes. On an existing section, type in editable headings and text, use the section actions, or choose the pencil or **Edit content** to reopen the complete form. The narrow **Block** sidebar keeps layout, width, spacing, colors and other settings. Preview the page to use sliders, tabs, comparison handles, links and forms.

| Section | First steps |
| --- | --- |
| Text and media, Grid, Slider | Add text, images where available and links. Grids and sliders have repeatable entries. |
| Tabs | Give each tab a name and add text, an image or both. Each panel uses one Stack row. |
| Before and after, Video | Choose both comparison images or supply a video URL or upload. A modal video needs a thumbnail. |
| Logos, Statistics, Showcase | Add logos, labeled values or showcase images. Choose a supported presentation in the sidebar. |
| FAQ accordion, Section links | Add questions and answers. To link to a section, give it an Anchor ID and enter that same ID without a hash in Section links. Links are manual. |
| Reusable block, Post list | Select a published library record or a public content type. Lists show up to 24 entries and do not paginate. |
| WPForms, Search form, Embed | Choose a published form, use the site's search, or provide a supported HTTPS YouTube, Vimeo or Google Maps embed URL with an accessible title. Forms from WPForms and external embeds have a summary in the editor and render in Preview. |

The picker follows the site's eligible Stack rows. Legacy CTA and FAQ aliases share the same choices. The pilot uses a subset of the Classic fields for each layout. It does not import arbitrary nested layouts, scripts or shortcodes. Run `wp --user=<editor> eval-file tests/catalog-check.php` on the populated visual clone to check coverage after a Stack update.

Type directly in headings and in the paragraph placeholders on the introduction, headline and call-to-action layouts. In block settings, **Text editing** switches between **Formatted** and **Type on page**. Each mode has its own text. Use Formatted for links and lists. Click once in a formatted paragraph or list item to open the ACF editor at that spot. Use the ACF controls for buttons. Click a photo to replace it from the Media Library. Click a card title or its description to edit that card, then choose **Apply changes**. Press Escape to cancel. **Manage cards** opens the full list for adding, removing and reordering cards. If a row is incomplete and the theme omits it, use **Edit content** to finish the row. Use List View to move sections. Save a draft, preview it at phone and desktop widths, then reopen it.

The narrow Page title field names the WordPress page. The Hero heading is the headline in the page. Select a section to reveal its optional image, text or button controls. The editor displays read-only copies of the site header and footer. Toggle **Show header and footer** in **MRN sections**. These copies come from the page preview, or from the homepage for a new auto-draft. Use Preview to test navigation, forms, live motion and links.

Select a Logos section and choose **Add logo** to pick an image. Click a logo to replace it, or drag it onto another logo to move it. You can also focus the logo and use **Alt + Left** or **Alt + Right**. The label and link move with the logo. Use **Edit content** to manage labels, links and removals. Choose **Labeled Logos** in **Logo Presentation** to show labels and the description below the logos. A logo slider shows all items for editing on the canvas. Preview the page to test the slider.

Select a section and choose **Edit content**. Expand **Label and subheading** to add a short label above the heading or a subheading below it. On a two-column section they sit with the heading in the text column. Once populated, either can be edited on the canvas. Clear the field to remove it. Empty fields take up no space.

**Section width** starts at **Layout default** to preserve the selected design. Choose **Site default** to follow the site-wide row setting. **Content** and **Wide** use the limits shown from Site Styles. **Full Width** uses the available space inside the row's margins and padding. A narrower screen automatically reduces the available width. On Cards, **Card grid width** can limit the cards independently of the section heading.

**Margin above** and **Margin below** control the gap outside the section. **Top padding** and **Bottom padding** control the space inside its background. For a smaller gap between two sections, check the bottom margin of the first and the top margin of the second.

Keep **Layout default** for the original layout and its theme styling. Choose **Site default** for the site-wide spacing on that edge, or choose a named preset from Site Styles. The block saves the preset name so changes to its desktop and mobile values carry through to the editor and the page. On MRN Web Designs, an explicit selection takes precedence over the child theme's fixed phone spacing on that edge. A missing preset falls back to the layout until you replace it.

**Background color** lists the current site’s **Site Colors**. Choose **Layout default** to restore the section’s original background. Saved blocks reference a color by its slug, so changing its value in Site Colors updates every section using it. If a color is removed, the layout default applies. A site with no palette has no color picker. Check text and link contrast in Preview when choosing a darker background. **Auto** restores the original **Text alignment**. Click **Save draft** to keep content and design changes. If you see Content Permissions (AME) in Meta Boxes, expand it only to review access rules.

For a team trial, ask each editor to change a headline, replace an image, update a link, move a section and add a card. Record where they needed help and whether they could finish without opening a developer setting. Work on separate drafts and keep the original sample intact.

## Content and rendering

The default affects only new auto-drafts created by the WordPress page screen. The protected post meta key `_mrn_visual_editor` identifies visual pages. The block data lives in WordPress post content. Legacy pages keep their original fields and rendering paths. A visual page renders its own blocks through the MRN row renderers. The pilot does not combine legacy sections and blocks on a single page.

The runtime consists of `mrn-visual-editor.php`, `includes/`, `templates/` and `blocks/`. Keep tests and migration scripts outside the public plugin directory. The MRN Web Designs child supplies its own main landmark. Other child themes with custom page templates, headers or footers need a compatibility check before adoption. Navigation, layout presets, shared sections and editor-role policies still require site-specific review.

## Check editor layout

Insert a new FAQ, Logos and Cards section and verify each opens its own expanded form. After **Done**, check that the sidebar shows section settings and no repeater. Reopen the content using the pencil, then switch blocks to check that selection alone does not launch a form. On a disposable draft, reorder two linked logos using a drag and the keyboard. Cancel an image pick and confirm the item count is unchanged. Save, reload and check that each image retains its link and label. Confirm that no editing controls appear in Preview.

Compare the saved visual draft and its preview at equal **content** widths. Measure the editor iframe after the sidebar opens or closes. Allow fonts and images to finish loading, then compare the unselected sections relative to the top of the hero. Check desktop, tablet, and phone widths for matching line breaks, fonts, colors, button shapes, card columns, image size and vertical gaps. For a hero with no image or link, measure from the last paragraph to the next photo frame. Select the paragraph, type, then deselect. The gap should remain unchanged throughout. Check that **Choose image** and **Add button** appear on selection and remain usable by keyboard.

On a visual page, verify that the legacy Flexible Elements box is absent and that a previously enlarged Meta Boxes drawer shrinks when all its panels are closed. An authorized administrator must still be able to expand Content Permissions. Confirm the original fields remain available on an ordinary Classic page. Use disposable drafts for typing, reordering, saving and reopening checks.

On a disposable copy of About MRN, click inside a formatted paragraph, type a word, then immediately click the third list item and type another word. Verify that each click puts the cursor at the chosen spot. Save and reopen the draft. Confirm both edits and all six list items, then repeat in reverse order.

Expand Label and subheading with the keyboard and populate both on the statement. Edit them on the canvas, choose Content width, save and reload. Compare the editor and Preview on desktop, tablet and phone. Verify that clearing both and restoring Layout default leaves no extra space. On a wide desktop, try a Wide cards section with a Content card grid. Check that the heading and card grid have independent limits.

On the same copy, change the middle card's title, description and photo. Confirm the other two cards stay unchanged after saving and reopening. Repeat with keyboard activation and Escape. Check a standalone photo replacement. Try different top and bottom presets, a light background from Site Colors and Right alignment. Check the saved values after reloading, compare the editor with Preview, and reset one edge to Layout default. Toggle the header and footer and confirm that this alone does not mark a saved draft as changed. Check desktop and phone widths.

## Reproduce the sample

On the isolated visual Local Hub clone, run the following from this directory with the site's WordPress CLI and a user who can edit pages. Pass the PHP files over stdin if WordPress runs in the Local Hub guest.

```sh
wp --user="$EDITOR_ID" eval-file scripts/content/20261229-visual-sample.php
wp --user="$EDITOR_ID" eval-file scripts/content/20261229-visual-sample.php apply
wp --user="$EDITOR_ID" eval-file tests/migration-check.php
```

The dry run checks source layouts, field keys, image, alt and link destinations. Apply creates one new sample draft using selected existing fields. Run the check before changing the draft. Reapplying preserves the draft. No existing page is converted. A complete migration would need a mapping and parity check for each layout, nested field and reference, plus an explicit page-by-page adoption and rollback plan.

## About MRN trial

Use the same local CLI setup as above for a separate draft with all seven About MRN sections. The script validates the source rows, field definitions and media before creating a draft. Reapplying preserves the draft and its edits. The read-only comparison checks background color references, desktop and mobile vertical spacing, normalized text, image URLs and alt text before team edits.

```sh
wp --user="$EDITOR_ID" eval-file scripts/content/20261229-visual-about.php
wp --user="$EDITOR_ID" eval-file scripts/content/20261229-visual-about.php apply
wp --user="$EDITOR_ID" eval-file tests/about-check.php
```

The named designs match the MRN Web Designs child theme. The editor keeps the feature image still while editing. Preview the page to see the site's surrounding layout and scrolling behavior. The draft preserves the statement heading's line breaks and omits its original text-reveal animation. Check other child themes separately before offering these designs.

## Rollback and distribution

Choose Classic to stop creating new visual pages. Existing visual pages still need this plugin and its rendering dependencies. Keep it active while any visual page is in use. For a discarded lab, preserve any drafts needed for review before retiring the isolated runtime.

Do not distribute the prototype through automatic updates. Before making it available to other sites, qualify the standalone plugin against supported parent, child, ACF and editor versions, verify revisions, autosaves, permissions, accessible previews and performance, and follow the optional shared plugin release process. Installing or enabling the feature on another site is a separate decision.

The isolated MRN Web Designs clone uses the local-only MU fixture in `fixtures/visual/` to indicate that its disconnected newsletter form cannot accept submissions. Never package this fixture with the plugin. The optional `repair-card-titles` script argument corrects a line-break spacing issue only when the entire original generated draft body still matches.
