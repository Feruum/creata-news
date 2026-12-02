# Regional news explorer

- Make `/{locale}/regions` the dedicated public geography page. Keep the existing /world redirect and current latest filters. Replace the large home globe with an editorial entry link; add a discoverable regions-menu and quick-search link.
- Use the existing published localized article summaries and region grouping, with pins for geolocated groups. Render empty/error states; a single region still works on the dedicated page.
- Build a larger full-page interactive atlas: draggable globe with actual land points, active marker label, keyboard rotation, selected story preview, and all stories from the selected region below. Persist the selected region in the query string, including reload/deep links. Pointer selection animates along the shortest longitude; drag interrupts it; keyboard and reduced motion update instantly.
- Keep Creata typography and palette. No extra WebGL/dependencies, no API/schema changes. Verify the standalone route, home/menu entry, region choice, animation/drag/keyboard, exact published links, RU/KK/EN & 320px, zero/one region, and build.
