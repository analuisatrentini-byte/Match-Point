import SwiftUI

/// A native, responsive card in Match Time's plum/ink palette. Surface
/// accent colors supplement text labels rather than being the only signal.
struct TournamentStadiumCard: View {
    let tournament: Tournament
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @ScaledMetric(relativeTo: .title) private var daySize = 38.0

    private var stadium: TournamentStadium? { TournamentStadium.forTournament(tournament) }
    private var surface: String { tournament.surface.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var palette: SurfacePalette { SurfacePalette(surface: surface) }
    private var status: TournamentCardMetadata.CalendarStatus {
        TournamentCardMetadata.CalendarStatus.resolve(
            start: tournament.startDate, end: tournament.endDate,
            now: .now, calendar: TournamentCalendarDates.calendar
        )
    }
    private var category: String {
        TournamentCardMetadata.category(name: tournament.name,
            tour: tournament.tour == .atp ? "ATP" : "WTA", isMajor: tournament.isMajor,
            stadium: stadium, year: TournamentCalendarDates.calendar.component(.year, from: tournament.startDate))
    }
    private var location: String {
        [tournament.city, tournament.country].filter {
            !["", "tbd", "tba", "unknown"].contains($0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased())
        }.joined(separator: ", ")
    }

    var body: some View {
        Group {
            if dynamicTypeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(alignment: .top, spacing: 12) {
                        dateColumn
                        details
                    }
                    if let stadium { artwork(stadium).frame(maxWidth: .infinity, alignment: .trailing) }
                }
            } else {
                HStack(alignment: .center, spacing: 10) {
                    dateColumn
                    details
                    if let stadium {
                        artwork(stadium)
                            .frame(width: tournament.isMajor ? 124 : 116)
                            .accessibilityHidden(true)
                    }
                }
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .frame(minHeight: 128)
        .foregroundStyle(.white)
        .background {
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(LinearGradient(colors: [palette.tint, Color(red: 0.10, green: 0.075, blue: 0.20)],
                                     startPoint: .topLeading, endPoint: .bottomTrailing))
        }
        .overlay {
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .strokeBorder(palette.accent.opacity(0.48), lineWidth: tournament.isMajor ? 1.5 : 0.75)
        }
    }

    private var dateColumn: some View {
        VStack(spacing: 0) {
            Text(TournamentCalendarDates.format(tournament.startDate, template: "d"))
                .font(.system(size: daySize, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(palette.accent)
            Text(TournamentCalendarDates.format(tournament.startDate, template: "MMM"))
                .font(.caption.weight(.bold))
                .textCase(.uppercase)
                .foregroundStyle(.white)
        }
        .frame(minWidth: 38)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(TournamentCalendarDates.format(tournament.startDate, template: "MMMMd"))
        .padding(.trailing, 8)
        .overlay(alignment: .trailing) {
            Rectangle().fill(palette.accent.opacity(0.38)).frame(width: 1).padding(.vertical, 3)
        }
    }

    private var details: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(tournament.name)
                    .font(.system(.headline, design: .default).weight(.heavy))
                    .fontWidth(.condensed)
                    .fixedSize(horizontal: false, vertical: true)
                    .layoutPriority(1)
                if tournament.isFavorite {
                    Image(systemName: "star.fill").font(.caption2).foregroundStyle(.yellow)
                        .accessibilityLabel("Favorito")
                }
            }
            HStack(spacing: 5) {
                Text(category)
                    .font(.caption2.weight(.heavy))
                    .foregroundStyle(Color(red: 0.09, green: 0.07, blue: 0.16))
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background(palette.accent, in: Capsule())
                if tournament.isMajor {
                    Text(tournament.tour == .atp ? "ATP" : "WTA")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.white.opacity(0.86))
                }
            }
            Text(surface.isEmpty || surface.lowercased() == "unknown" ? "Superfície a confirmar" : surface)
                .font(.caption.weight(.semibold))
                .foregroundStyle(palette.accent)
            if !location.isEmpty {
                Text(location)
                    .font(.caption2)
                    .foregroundStyle(.white.opacity(0.85))
            } else {
                Text("Local a confirmar")
                    .font(.caption2)
                    .foregroundStyle(.white.opacity(0.85))
            }
            Text(TournamentCalendarDates.format(tournament.startDate, template: "MMMd") + " – " +
                 TournamentCalendarDates.format(tournament.endDate, template: "MMMd"))
                .font(.caption2.monospacedDigit())
                .foregroundStyle(.white.opacity(0.85))
            statusText
                .font(.caption2.weight(.semibold))
                .foregroundStyle(.white)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var statusText: some View {
        // Schedule-derived period, not an assertion of live provider status.
        switch status {
        case .upcoming: Text("Previsto")
        case .current: Text("Período atual")
        case .ended: Text("Período encerrado")
        case .unconfirmed: Text("Período a confirmar")
        }
    }

    private func artwork(_ venue: TournamentStadium) -> some View {
        VStack(spacing: 2) {
            ForEach(venue.assetNames, id: \.self) { name in
                Image(name)
                    .resizable()
                    .scaledToFit()
                    .shadow(color: .black.opacity(0.44), radius: 5, x: 2, y: 5)
            }
        }
        .accessibilityHidden(true)
    }

    private struct SurfacePalette {
        let tint: Color
        let accent: Color

        init(surface: String) {
            let value = surface.lowercased()
            if value.contains("clay") || value.contains("saibro") {
                tint = Color(red: 0.32, green: 0.14, blue: 0.20)
                accent = Color(red: 1.0, green: 0.63, blue: 0.45)
            } else if value.contains("grass") || value.contains("grama") {
                tint = Color(red: 0.12, green: 0.28, blue: 0.23)
                accent = Color(red: 0.73, green: 0.98, blue: 0.48)
            } else if value.contains("hard") {
                tint = Color(red: 0.18, green: 0.18, blue: 0.39)
                accent = Color(red: 0.65, green: 0.79, blue: 1.0)
            } else {
                tint = Color(red: 0.24, green: 0.15, blue: 0.35)
                accent = Color(red: 0.82, green: 0.72, blue: 0.99)
            }
        }
    }
}
