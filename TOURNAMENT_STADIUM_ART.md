# Tournament cards — staging design and editorial artwork

Original generated architectural maquettes, not photos, verified architectural plans or TennisDraft assets. The artwork is decorative: app dates, tour, location, surface, cache, navigation and synchronization continue to use existing tournament records. Status describes the scheduled date range, not a confirmed live result. No new provider or production migration is needed.

The current 18-venue editorial atlas covers Brisbane, Hong Kong, Auckland, Adelaide, Melbourne, Indian Wells, Roland Garros, Wimbledon, New York (Arthur Ashe), Miami, Monte Carlo, Madrid, Rome, Queen's, Halle, Cincinnati, Shanghai and Paris Masters. Multiple tours sharing a venue may share its illustration. The images are venue-inspired approximations, not official architectural models. Unknown or contradictory records render the complete information card without an invented venue image. The artwork association is limited to 2026–2027 until future or historical editions are reviewed.

Source references for venue identity and the 2027 date/category context:
- ATP official 2027 calendar: https://www.atptour.com/-/media/files/calendar-pdfs/2026/2027-atp-tour-calendar-14-january-2026-updated.pdf
- WTA official 2027 tournaments: https://www.wtatennis.com/tournaments?status=all&year=2027
- ATP tournament directory: https://www.atptour.com/-/media/files/media-guide/2026/2026-atp-media-guide-intro-administration-tournament.pdf
- Auckland: https://www.tennisauckland.co.nz/play/manukadoctorarena
- Indian Wells: https://indianwellstennisgarden.com/about/history/
- Roland Garros: https://stade.rolandgarros.com/en/places/court-philippe-chatrier
- WTA Hong Kong: https://www.wtatennis.com/tournaments/1074/hong-kong-china/2027

Categories use the explicit tournament name, existing Grand Slam classification, or the reviewed 2027 category for a recognized event and tour. Unconfirmed tiers show ATP/WTA only. Official calendar dates are not imported or overwritten by artwork metadata.

The annual view remains an expanded chronological list, with monthly mode, filters, search, favorite swipe, detail navigation, calendar entry and refresh preserved. The art asset names are unit-tested; the four opening examples have a dedicated simulator screenshot test using an explicitly requested UI-test-only fixture. Fixtures never establish actual provider coverage. The iOS staging workflow exports screenshot attachments for visual review, in addition to full suite logs. Do not consider visual comparison complete until screenshots from the actual simulator have been checked.

Remaining: individually research and create assets for the rest of the ATP/WTA calendar, review venue fidelity against venue-specific architecture, and verify screenshots in light/dark mode, compact and accessibility text sizes.
