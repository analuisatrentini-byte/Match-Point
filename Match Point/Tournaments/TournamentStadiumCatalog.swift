import Foundation

/// Editorial artwork, never a source of tournament dates, location, surface,
/// results, or a venue confirmation. Each image depicts a distinct known venue.
/// The catalog deliberately has no generic stadium fallback.
enum TournamentStadium: String, CaseIterable {
    case brisbane = "Brisbane"
    case hongKong = "HongKong"
    case auckland = "Auckland"
    case adelaide = "Adelaide"
    case melbourne = "Melbourne"
    case indianWells = "IndianWells"
    case rolandGarros = "RolandGarros"
    case wimbledon = "Wimbledon"
    case usOpen = "USOpen"
    case miami = "Miami"
    case monteCarlo = "MonteCarlo"
    case madrid = "Madrid"
    case rome = "Rome"
    case queens = "Queens"
    case halle = "Halle"
    case cincinnati = "Cincinnati"
    case shanghai = "Shanghai"
    case parisMasters = "ParisMasters"

    var assetName: String { "Stadium" + rawValue }

    private static func normalized(_ value: String) -> String {
        value.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX"))
            .lowercased()
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    private static func contains(_ value: String, _ phrase: String) -> Bool {
        (" " + value + " ").contains(" " + normalized(phrase) + " ")
    }

    static func resolve(name: String, city: String, surface: String, year: Int) -> Self? {
        // Historical venues may have moved; do not project present-day artwork
        // backwards or assume future editions outside this editorial atlas.
        guard (2026...2027).contains(year) else { return nil }
        let event = normalized(name)
        let location = normalized(city)
        let court = normalized(surface)
        let unknownLocation = ["", "tbd", "tba", "unknown"].contains(location)
        let unknownSurface = ["", "tbd", "tba", "unknown"].contains(court)
        let excluded = ["challenger", "itf", "junior", "qualifying", "qualification"]
        guard !excluded.contains(where: { contains(event, $0) }) else { return nil }
        func matches(_ names: [String], cities: [String], courtType: String) -> Bool {
            names.contains { contains(event, $0) }
                && (unknownLocation || cities.contains { contains(location, $0) })
                && (unknownSurface || court.contains(courtType))
        }

        // Specific names first. The city guard avoids treating, e.g., the
        // Paris Masters as Roland Garros or the WTA Birmingham event as Queen's.
        if matches(["brisbane"], cities: ["brisbane"], courtType: "hard") { return .brisbane }
        if matches(["hong kong"], cities: ["hong kong"], courtType: "hard") { return .hongKong }
        if matches(["auckland", "asb classic"], cities: ["auckland"], courtType: "hard") { return .auckland }
        if matches(["adelaide"], cities: ["adelaide"], courtType: "hard") { return .adelaide }
        if matches(["australian open"], cities: ["melbourne"], courtType: "hard") { return .melbourne }
        if matches(["indian wells", "bnp paribas open"], cities: ["indian wells"], courtType: "hard") { return .indianWells }
        if matches(["roland garros", "french open"], cities: ["paris", "roland garros"], courtType: "clay") { return .rolandGarros }
        if matches(["wimbledon"], cities: ["london", "wimbledon"], courtType: "grass") { return .wimbledon }
        if matches(["us open", "u s open"], cities: ["new york", "flushing meadows", "queens", "flushing"], courtType: "hard") { return .usOpen }
        if matches(["miami"], cities: ["miami", "miami gardens"], courtType: "hard") { return .miami }
        if matches(["monte carlo"], cities: ["monte carlo", "roquebrune cap martin", "monaco"], courtType: "clay") { return .monteCarlo }
        if matches(["madrid"], cities: ["madrid"], courtType: "clay") { return .madrid }
        if matches(["rome", "roma", "internazionali bnl d italia", "italian open"], cities: ["rome", "roma"], courtType: "clay") { return .rome }
        if matches(["queen s club", "queens club", "queens", "queen s", "hsbc championships"], cities: ["london", "queens club"], courtType: "grass") { return .queens }
        if matches(["halle", "terra wortmann open"], cities: ["halle"], courtType: "grass") { return .halle }
        if matches(["cincinnati", "western southern open", "western and southern open"], cities: ["cincinnati", "mason"], courtType: "hard") { return .cincinnati }
        if matches(["shanghai"], cities: ["shanghai"], courtType: "hard") { return .shanghai }
        if matches(["paris masters", "rolex paris masters", "atp paris"], cities: ["paris", "nanterre", "la defense"], courtType: "hard") { return .parisMasters }
        return nil
    }

    static func forTournament(_ tournament: Tournament) -> Self? {
        resolve(name: tournament.name, city: tournament.city, surface: tournament.surface,
                year: TournamentCalendarDates.calendar.component(.year, from: tournament.startDate))
    }
}

/// Only show tier information that the model actually carries in its name or
/// existing major classification. The API does not expose a separate tier.
enum TournamentCardMetadata {
    static func category(name: String, tour: String, isMajor: Bool, stadium: TournamentStadium? = nil, year: Int? = nil) -> String {
        if isMajor { return "Grand Slam" }
        let upper = name.uppercased()
        for tier in ["1000", "500", "250"] {
            if upper.contains("ATP " + tier) { return "ATP " + tier }
            if upper.contains("WTA " + tier) { return "WTA " + tier }
            if upper.contains("MASTERS " + tier) { return tour + " " + tier }
        }
        // Version-scoped categories verified against the official 2027 calendars.
        // Do not infer a level for an unrecognized event or other season.
        if year == 2027, let stadium {
            if tour == "ATP" {
                switch stadium {
                case .brisbane, .hongKong, .auckland, .adelaide: return "ATP 250"
                case .queens, .halle: return "ATP 500"
                case .indianWells, .miami, .monteCarlo, .madrid, .rome, .cincinnati, .shanghai, .parisMasters:
                    return "ATP 1000"
                default: break
                }
            } else if tour == "WTA" {
                switch stadium {
                case .brisbane, .adelaide: return "WTA 500"
                case .auckland, .hongKong: return "WTA 250"
                default: break
                }
            }
        }
        return tour
    }

    enum CalendarStatus: Equatable {
        case upcoming, current, ended, unconfirmed
        static func resolve(start: Date, end: Date, now: Date, calendar: Calendar) -> Self {
            guard end >= start else { return .unconfirmed }
            let day = calendar.startOfDay(for: now)
            if day < calendar.startOfDay(for: start) { return .upcoming }
            if day > calendar.startOfDay(for: end) { return .ended }
            return .current
        }
    }
}
