import SwiftUI
import SwiftData
import EventKit
import EventKitUI

struct ToursView: View {
    @Environment(\.modelContext) private var context
    @EnvironmentObject private var analyticsStore: ProductAnalyticsStore
    @Query private var tournaments: [Tournament]
    @State private var isSyncing = false
    @State private var selectedTour: Tournament.Tour? = nil
    @State private var selectedSurface: String = ""
    @State private var searchText: String = ""

    @State private var selectedYear = TournamentCalendarDates.calendar.component(.year, from: .now)
    @State private var selectedMonth = TournamentCalendarDates.calendar.component(.month, from: .now)
    @State private var annual = true
    @State private var majorsOnly = false
    @State private var eventDraft: TournamentCalendarDraft?

    init() {
        _tournaments = Query(sort: \Tournament.startDate, order: .forward)
    }

    var body: some View {
        List {
            Section {
                HStack(spacing: 12) {
                    SyncFreshnessLabel(scope: .tournaments, isSyncing: isSyncing)
                        .lineLimit(1)
                        .minimumScaleFactor(0.82)
                    Spacer()
                    if activeFilterCount > 0 {
                        Button {
                            selectedTour = nil
                            selectedSurface = ""
                            majorsOnly = false
                        } label: {
                            Label("Limpar filtros", systemImage: "xmark.circle.fill")
                                .font(.caption.weight(.semibold))
                                .labelStyle(.titleAndIcon)
                                .lineLimit(1)
                                .minimumScaleFactor(0.82)
                        }
                        .buttonStyle(.borderless)
                        .tint(.matchPointGreen)
                        .accessibilityIdentifier("tours-clear-filters")
                    }
                }
                .frame(maxWidth: .infinity, alignment: .center)
                .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 4, trailing: 16))
                .listRowBackground(Color.clear)
            }

            Section {
                VStack(spacing: 10) {
                    Stepper(String(selectedYear), value: $selectedYear, in: 2000...2200)
                        .accessibilityIdentifier("tours-season-picker")
                    Picker("Visualização", selection: $annual) {
                        Text("Mensal").tag(false)
                        Text("Anual").tag(true)
                    }
                    .pickerStyle(.segmented)
                    .accessibilityIdentifier("tours-calendar-mode")
                    if !annual {
                        Picker("Mês", selection: $selectedMonth) {
                            ForEach(1...12, id: \.self) { month in
                                Text(TournamentCalendarDates.calendar.monthSymbols[month - 1]).tag(month)
                            }
                        }
                        .accessibilityIdentifier("tours-month-picker")
                    }
                    tournamentFilterPicker(
                        options: [
                            ("Todos", nil as Tournament.Tour?),
                            ("ATP", .atp),
                            ("WTA", .wta)
                        ],
                        selection: $selectedTour
                    )
                    .accessibilityIdentifier("tours-tour-filter")

                    tournamentFilterPicker(
                        options: [
                            ("Todas", ""),
                            ("Hard", "Hard"),
                            ("Clay", "Clay"),
                            ("Grass", "Grass")
                        ],
                        selection: $selectedSurface
                    )
                    .accessibilityIdentifier("tours-surface-filter")
                    Toggle("Grand Slams", isOn: $majorsOnly)
                        .accessibilityIdentifier("tours-major-filter")
                    Text("Calendário disponível na última sincronização. Meses sem registros não significam ausência de torneios.")
                        .font(.caption2)
                        .foregroundStyle(Color.readableSecondary)

                }
                .padding(.vertical, 2)
                .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 8, trailing: 16))
                .listRowBackground(Color.clear)
            }

            if filteredTournaments.isEmpty {
                Section {
                    if tournaments.isEmpty {
                        EmptyStateActionCard(
                            title: "Circuito ainda em cache",
                            message: "O calendário aparece assim que a próxima sincronização da API terminar.",
                            systemImage: "trophy"
                        )
                        .listRowBackground(Color.clear)
                        .listRowInsets(EdgeInsets(top: 8, leading: 12, bottom: 8, trailing: 12))
                    } else {
                        ContentUnavailableView(
                            "Nenhum torneio encontrado",
                            systemImage: "line.3.horizontal.decrease.circle",
                            description: Text("Ajuste busca e filtros para ampliar os resultados.")
                        )
                        .tournamentCardRow()
                    }
                }
            }

            ForEach(annual ? Array(1...12) : [selectedMonth], id: \.self) { month in
                let rows = tournamentsForMonth(month)
                Section {
                    if rows.isEmpty {
                        Text("Nenhum torneio confirmado no cache para este mês.")
                            .font(.caption)
                            .foregroundStyle(Color.readableSecondary)
                    } else {
                        ForEach(rows) { t in
                            NavigationLink(destination: TournamentDetailView(tournament: t)) {
                                tournamentCard(t)
                            }
                            .buttonStyle(.plain)
                            .tournamentCardRow()
                            .favoriteSwipeAction(isFavorite: t.isFavorite) {
                                let willFavorite = !t.isFavorite
                                t.isFavorite.toggle()
                                AutoSyncTracker.reset(.matches)
                                AutoSyncTracker.reset(.liveMatches)
                                if willFavorite {
                                    analyticsStore.record(
                                        ProductAnalyticsEventName.favoriteTournamentChosen,
                                        properties: ["tournamentID": t.behaviorKey, "surface": "tours-list"]
                                    )
                                }
                                Task { await AlertEventEngine.shared.refreshScheduledNotifications(in: context, force: true) }
                            }
                            .contextMenu {
                                Button {
                                    let draft = TournamentCalendarDraft(tournament: t)
                                    if draft.dates != nil { eventDraft = draft }
                                } label: {
                                    Label("Adicionar ao calendário", systemImage: "calendar.badge.plus")
                                }
                            }
                        }
                        .onDelete { indexes in
                            // Indexes are relative to this rendered section, not the unfiltered cache.
                            indexes.map { rows[$0] }.forEach(context.delete)
                        }
                    }
                } header: {
                    Text(TournamentCalendarDates.calendar.monthSymbols[month - 1])
                        .font(.headline)
                }
            }
        }
        .sheet(item: $eventDraft) { draft in
            TournamentCalendarEditor(draft: draft) { eventDraft = nil }
        }
        .listStyle(.plain)
        // Search bar SEMPRE visível (não esconde ao scroll). Antes era o
        // default `.automatic`, que combinado com o segmented picker do
        // CircuitView em `safeAreaInset(.top)` deixava o campo de busca
        // escondido até o usuário descobrir o swipe-down. Forçar `.always`
        // garante que tanto Torneios quanto Rankings (que já força .always)
        // mostrem a busca de forma consistente.
        .searchable(
            text: $searchText,
            placement: .navigationBarDrawer(displayMode: .always),
            prompt: Text("Buscar torneio, cidade ou país")
        )
        .refreshable { if !isSyncing { await runAutoSync() } }
        .task {
            guard AutoSyncTracker.shouldSync(.tournaments), !isSyncing else { return }
            await runAutoSync()
        }
        .appleSportsBackground(.royal)
        .navigationTitle("Tours")
        .onDisappear { searchText = "" }
    }

    private var activeFilterCount: Int {
        var n = 0
        if selectedTour != nil { n += 1 }
        if !selectedSurface.isEmpty { n += 1 }
        if majorsOnly { n += 1 }
        return n
    }

    private func tournamentFilterPicker<SelectionValue: Hashable>(
        options: [(label: String, value: SelectionValue)],
        selection: Binding<SelectionValue>
    ) -> some View {
        HStack(spacing: 3) {
            ForEach(options, id: \.value) { option in
                Button {
                    withAnimation(.easeInOut(duration: 0.18)) {
                        selection.wrappedValue = option.value
                    }
                } label: {
                    Text(option.label)
                        .font(.caption.weight(.semibold))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                        .foregroundStyle(selection.wrappedValue == option.value ? Color.black : Color.readableSecondary)
                        .background(
                            Capsule(style: .continuous)
                                .fill(selection.wrappedValue == option.value ? Color.matchPointGreen : Color.clear)
                                .overlay(
                                    Capsule(style: .continuous)
                                        .strokeBorder(selection.wrappedValue == option.value ? Color.white.opacity(0.28) : Color.clear, lineWidth: 1)
                                )
                        )
                }
                .buttonStyle(.plain)
            }
        }
        .padding(3)
        .background(
            Capsule(style: .continuous)
                .fill(Color.black.opacity(0.50))
                .overlay(Capsule(style: .continuous).strokeBorder(Color.cardSurfaceStroke.opacity(0.26), lineWidth: 1))
        )
    }

    private func tournamentCard(_ tournament: Tournament) -> some View {
        let dateRange = "\(TournamentCalendarDates.format(tournament.startDate, template: "MMMd"))–\(TournamentCalendarDates.format(tournament.endDate, template: "MMMd"))"

        return HStack(alignment: .top, spacing: 14) {
            VStack(spacing: 4) {
                Text(TournamentCalendarDates.format(tournament.startDate, template: "MMM"))
                    .font(.caption2.weight(.heavy))
                    .foregroundStyle(Color.readableSecondary)
                    .textCase(.uppercase)
                Text(TournamentCalendarDates.format(tournament.startDate, template: "d"))
                    .font(.title3.monospacedDigit().weight(.heavy))
            }
            .frame(width: 48, height: 54)
            .background(Color.cardOverlaySoft)
            .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))

            VStack(alignment: .leading, spacing: 7) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(tournament.name)
                        .font(.headline.weight(.semibold))
                        .lineLimit(2)
                    if tournament.isFavorite {
                        Image(systemName: "star.fill")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(.yellow)
                    }
                    Spacer(minLength: 0)
                    Text(tournament.tour == .atp ? "ATP" : "WTA")
                        .font(.caption2.weight(.heavy))
                        .foregroundStyle(.green)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(Color.green.opacity(0.14), in: Capsule())
                }

                Label("\(displayCity(for: tournament)), \(displayCountry(for: tournament))", systemImage: "mappin.and.ellipse")
                    .font(.caption)
                    .foregroundStyle(Color.readableSecondary)
                    .lineLimit(1)

                HStack(spacing: 8) {
                    tournamentPill(displaySurface(for: tournament), systemImage: "circle.grid.2x2.fill")
                    tournamentPill(dateRange, systemImage: "calendar")
                }
            }
        }
    }

    private func tournamentPill(_ text: String, systemImage: String) -> some View {
        Label(text, systemImage: systemImage)
            .font(.caption2.weight(.semibold))
            .foregroundStyle(Color.readableSecondary)
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .background(Color.cardOverlaySoft, in: Capsule())
            .lineLimit(1)
    }

    private var filteredTournaments: [Tournament] {
        tournaments.filter { t in
            guard t.isMainCircuitEvent else { return false }
            let matchesSearch = searchText.isEmpty || t.name.localizedCaseInsensitiveContains(searchText) || t.city.localizedCaseInsensitiveContains(searchText) || t.country.localizedCaseInsensitiveContains(searchText)
            let matchesTour = selectedTour == nil || t.tour == selectedTour!
            let matchesSurface = selectedSurface.isEmpty || t.surface.localizedCaseInsensitiveContains(selectedSurface)
            return matchesSearch && matchesTour && matchesSurface
                && (!majorsOnly || t.isMajor)
                && TournamentCalendarDates.overlaps(t.startDate, t.endDate, year: selectedYear, month: annual ? nil : selectedMonth)
        }
    }

    private func tournamentsForMonth(_ month: Int) -> [Tournament] {
        filteredTournaments.filter { t in
            if annual {
                // An event spanning New Year belongs to the first visible month;
                // otherwise show each event once, under its actual start month.
                return TournamentCalendarDates.firstVisibleMonth(t.startDate, in: selectedYear) == month
            }
            return TournamentCalendarDates.overlaps(t.startDate, t.endDate, year: selectedYear, month: month)
        }
    }

    private func displayCity(for tournament: Tournament) -> String {
        tournament.city == "TBD" ? "City TBA" : tournament.city
    }

    private func displayCountry(for tournament: Tournament) -> String {
        tournament.country == "TBD" ? "Country TBA" : tournament.country
    }

    private func displaySurface(for tournament: Tournament) -> String {
        tournament.surface == "Unknown" ? "Superfície a confirmar" : tournament.surface
    }

    @MainActor
    private func runAutoSync() async {
        isSyncing = true
        defer { isSyncing = false }
        AutoSyncTracker.markAttempted(.tournaments)
        let service = DataSyncService(context: context)
        do {
            try await service.syncTournaments(allowFallback: false)
            AutoSyncTracker.markSynced(.tournaments)
        } catch {
            // Torneios should not surface backend configuration banners in the
            // browsing UI. The Settings/diagnostics area owns setup guidance.
        }
    }
}

private extension View {
    func tournamentCardRow() -> some View {
        self
            .foregroundStyle(Color.white)
            .padding(14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.cardSurface)
            .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .stroke(Color.cardSurfaceStroke.opacity(0.30), lineWidth: 1)
            }
            .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
            .listRowSeparator(.hidden)
            .listRowBackground(Color.clear)
    }
}


// Provider dates are date-only values represented in the provider's declared
// time zone. Keep them stable when the device moves across time zones.
enum TournamentCalendarDates {
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = .current
        calendar.timeZone = TimeZone(identifier: TennisAPIConfiguration.timeZone) ?? .gmt
        return calendar
    }

    static func format(_ date: Date, template: String) -> String {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.locale = .current
        formatter.setLocalizedDateFormatFromTemplate(template)
        return formatter.string(from: date)
    }

    static func overlaps(_ start: Date, _ end: Date, year: Int, month: Int?) -> Bool {
        guard end >= start,
              let first = calendar.date(from: DateComponents(year: year, month: month ?? 1, day: 1)),
              let next = calendar.date(byAdding: month == nil ? .year : .month, value: 1, to: first)
        else { return false }
        return start < next && end >= first
    }

    static func firstVisibleMonth(_ start: Date, in year: Int) -> Int {
        calendar.component(.year, from: start) < year ? 1 : calendar.component(.month, from: start)
    }

    static func deviceDates(_ start: Date, _ end: Date, device: Calendar = .current) -> (Date, Date)? {
        let startComponents = calendar.dateComponents([.year, .month, .day], from: start)
        let endComponents = calendar.dateComponents([.year, .month, .day], from: end)
        // The all-day EventKit end date is exclusive. Never turn the last
        // tournament day into an omitted day due to a timezone conversion.
        var local = Calendar(identifier: .gregorian)
        local.timeZone = device.timeZone
        guard let first = local.date(from: startComponents), let last = local.date(from: endComponents),
              last >= first, let exclusive = local.date(byAdding: .day, value: 1, to: last) else { return nil }
        return (first, exclusive)
    }
}

private struct TournamentCalendarDraft: Identifiable {
    let id = UUID()
    let title: String
    let location: String
    let dates: (Date, Date)?

    init(tournament: Tournament) {
        title = tournament.name
        location = "\(tournament.city), \(tournament.country)"
        dates = TournamentCalendarDates.deviceDates(tournament.startDate, tournament.endDate)
    }
}

private struct TournamentCalendarEditor: UIViewControllerRepresentable {
    let draft: TournamentCalendarDraft
    let dismiss: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(dismiss: dismiss) }
    func makeUIViewController(context: Context) -> EKEventEditViewController {
        let editor = EKEventEditViewController()
        editor.eventStore = context.coordinator.store
        let event = EKEvent(eventStore: context.coordinator.store)
        event.title = draft.title
        event.location = draft.location
        if let dates = draft.dates {
            event.startDate = dates.0
            event.endDate = dates.1
            event.isAllDay = true
        }
        editor.event = event
        editor.editViewDelegate = context.coordinator
        return editor
    }
    func updateUIViewController(_ uiViewController: EKEventEditViewController, context: Context) {}

    final class Coordinator: NSObject, EKEventEditViewDelegate {
        let store = EKEventStore()
        let dismiss: () -> Void
        init(dismiss: @escaping () -> Void) { self.dismiss = dismiss }
        func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
            dismiss()
        }
    }
}
