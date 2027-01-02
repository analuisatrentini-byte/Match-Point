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

    case perth = "Perth"
    case sydney = "Sydney"
    case montpellier = "Montpellier"
    case dallas = "Dallas"
    case rotterdam = "Rotterdam"
    case buenosAires = "BuenosAires"
    case doha = "Doha"
    case rio = "Rio"
    case delrayBeach = "DelrayBeach"
    case acapulco = "Acapulco"
    case dubai = "Dubai"
    case santiago = "Santiago"
    case bucharest = "Bucharest"
    case houston = "Houston"
    case marrakech = "Marrakech"
    case barcelona = "Barcelona"
    case munich = "Munich"
    case hamburg = "Hamburg"
    case geneva = "Geneva"
    case rosmalen = "Rosmalen"
    case stuttgartGrass = "StuttgartGrass"
    case mallorca = "Mallorca"
    case eastbourne = "Eastbourne"
    case bastad = "Bastad"
    case gstaad = "Gstaad"
    case umag = "Umag"
    case kitzbuhel = "Kitzbuhel"
    case estoril = "Estoril"
    case washington = "Washington"
    case losCabos = "LosCabos"
    case toronto = "Toronto"
    case montreal = "Montreal"
    case winstonSalem = "WinstonSalem"
    case chengdu = "Chengdu"
    case hangzhou = "Hangzhou"
    case tokyo = "Tokyo"
    case beijing = "Beijing"
    case almaty = "Almaty"
    case stockholm = "Stockholm"
    case lyon = "Lyon"
    case basel = "Basel"
    case vienna = "Vienna"
    case brussels = "Brussels"
    case turin = "Turin"
    case laverLA = "LaverLA"
    case hobart = "Hobart"
    case abuDhabi = "AbuDhabi"
    case cluj = "Cluj"
    case ostrava = "Ostrava"
    case merida = "Merida"
    case austin = "Austin"
    case charleston = "Charleston"
    case bogota = "Bogota"
    case linz = "Linz"
    case stuttgartClay = "StuttgartClay"
    case rouen = "Rouen"
    case rabat = "Rabat"
    case strasbourg = "Strasbourg"
    case berlin = "Berlin"
    case nottingham = "Nottingham"
    case badHomburg = "BadHomburg"
    case athens = "Athens"
    case iasi = "Iasi"
    case prague = "Prague"
    case memphis = "Memphis"
    case monterrey = "Monterrey"
    case guadalajara = "Guadalajara"
    case saoPaulo = "SaoPaulo"
    case singapore = "Singapore"
    case seoul = "Seoul"
    case wuhan = "Wuhan"
    case ningbo = "Ningbo"
    case osaka = "Osaka"
    case guangzhou = "Guangzhou"
    case charlotte = "Charlotte"
    case laverLondon = "LaverLondon"
    case unitedCupBoth = "UnitedCupBoth"

    var assetName: String { "Stadium" + rawValue }

    var assetNames: [String] {
        self == .unitedCupBoth ? [Self.perth.assetName, Self.sydney.assetName] : [assetName]
    }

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

    static func resolve(name: String, city: String, surface: String, year: Int, tour: String? = nil) -> Self? {
        // Historical venues may have moved; do not project present-day artwork
        // backwards or assume future editions outside this editorial atlas.
        guard (2026...2027).contains(year) else { return nil }
        let event = normalized(name)
        let location = normalized(city)
        let translatedCourt = normalized(surface)
        let court: String
        switch translatedCourt {
        case "h", "ih", "hardcourt", "indoor hardcourt": court = "hard"
        case "cl", "saibro": court = "clay"
        case "g", "grama": court = "grass"
        default: court = translatedCourt.contains("saibro") ? "clay" : translatedCourt.contains("grama") ? "grass" : translatedCourt
        }
        let declaredTour = tour.map(normalized)
        let knownTour = declaredTour == "atp" || declaredTour == "wta" ? declaredTour :
            (contains(event, "atp") ? "atp" : contains(event, "wta") ? "wta" : nil)
        let unknownLocation = ["", "tbd", "tba", "unknown"].contains(location)
        let unknownSurface = ["", "tbd", "tba", "unknown"].contains(court)
        let excluded = ["challenger", "itf", "junior", "qualifying", "qualification", "wta 125", "125", "doubles", "utr"]
        guard !excluded.contains(where: { contains(event, $0) }) else { return nil }
        func matches(_ names: [String], cities: [String], courtType: String) -> Bool {
            names.contains { contains(event, $0) }
                && (unknownLocation || cities.contains { contains(location, $0) })
                && (unknownSurface || court.contains(courtType))
        }

        // Team event has two geographic venues, never an arbitrary single stadium.
        if contains(event, "united cup"), unknownSurface || court.contains("hard") {
            if unknownLocation || (contains(location, "perth") && contains(location, "sydney")) { return .unitedCupBoth }
            if contains(location, "perth") { return .perth }
            if contains(location, "sydney") { return .sydney }
            return nil
        }
        // Tour finals and city rotation must precede regular tournament names.
        if contains(event, "next gen") || contains(event, "davis cup") || contains(event, "billie jean king cup") { return nil }
        if contains(event, "laver cup") {
            if year == 2027, matches(["laver cup"], cities: ["los angeles", "inglewood"], courtType: "hard") { return .laverLA }
            if year == 2026, matches(["laver cup"], cities: ["london"], courtType: "hard") { return .laverLondon }
            return nil
        }
        if contains(event, "wta finals") {
            if year == 2027, matches(["wta finals"], cities: ["charlotte"], courtType: "hard") { return .charlotte }
            if year == 2026, matches(["wta finals"], cities: ["indian wells"], courtType: "hard") { return .indianWells }
            return nil
        }
        if contains(event, "atp finals") {
            return matches(["atp finals"], cities: ["turin", "torino"], courtType: "hard") ? .turin : nil
        }
        if ["national bank open", "omnium banque nationale", "canadian open", "canada masters", "rogers cup", "toronto", "montreal"].contains(where: { contains(event, $0) }) {
            guard unknownSurface || court.contains("hard") else { return nil }
            // Canada alternates the tours between Toronto and Montréal each year.
            let expected: Self? = knownTour.map { ($0 == "atp") == (year == 2027) ? .toronto : .montreal }
            let named: Self? = contains(event, "toronto") ? .toronto : contains(event, "montreal") ? .montreal : nil
            let located: Self? = contains(location, "toronto") ? .toronto : contains(location, "montreal") ? .montreal : nil
            guard unknownLocation || located != nil else { return nil }
            let options = [named, located, expected].compactMap { $0 }
            guard let first = options.first, options.allSatisfy({ $0 == first }) else { return nil }
            return first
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
        if unknownSurface, knownTour == nil, contains(event, "stuttgart") { return nil }
        func matchesTour(_ tours: [String]) -> Bool {
            guard let knownTour else { return tours.count == 2 || !unknownSurface }
            return tours.contains(knownTour)
        }
        if matchesTour(["atp"]), matches(["montpellier", "open occitanie", "open sud de france"], cities: ["montpellier", "perols"], courtType: "hard") { return .montpellier }
        if matchesTour(["atp"]), matches(["dallas"], cities: ["dallas", "frisco"], courtType: "hard") { return .dallas }
        if matchesTour(["atp"]), matches(["rotterdam", "abn amro open"], cities: ["rotterdam"], courtType: "hard") { return .rotterdam }
        if matchesTour(["atp"]), matches(["buenos aires", "argentina open"], cities: ["buenos aires"], courtType: "clay") { return .buenosAires }
        if matches(["doha", "qatar exxonmobil open", "qatar totalenergies open", "qatar total open", "qatar open"], cities: ["doha"], courtType: "hard") { return .doha }
        if matchesTour(["atp"]), matches(["rio de janeiro", "rio open"], cities: ["rio de janeiro", "rio"], courtType: "clay") { return .rio }
        if matchesTour(["atp"]), matches(["delray beach"], cities: ["delray beach"], courtType: "hard") { return .delrayBeach }
        if matchesTour(["atp"]), matches(["acapulco", "abierto mexicano telcel", "mexican open"], cities: ["acapulco"], courtType: "hard") { return .acapulco }
        if matches(["dubai"], cities: ["dubai"], courtType: "hard") { return .dubai }
        if matchesTour(["atp"]), matches(["santiago", "chile open"], cities: ["santiago"], courtType: "clay") { return .santiago }
        if year == 2026, matchesTour(["atp"]), matches(["bucharest", "bucuresti", "tiriac open", "romanian open"], cities: ["bucharest", "bucuresti"], courtType: "clay") { return .bucharest }
        if matchesTour(["atp"]), matches(["houston", "u s men s clay court", "us men s clay court"], cities: ["houston"], courtType: "clay") { return .houston }
        if matchesTour(["atp"]), matches(["marrakech", "marrakesh", "grand prix hassan ii"], cities: ["marrakech", "marrakesh"], courtType: "clay") { return .marrakech }
        if matchesTour(["atp"]), matches(["barcelona"], cities: ["barcelona"], courtType: "clay") { return .barcelona }
        if matchesTour(["atp"]), matches(["munich", "munchen", "bavarian international", "bmw open"], cities: ["munich", "munchen"], courtType: "clay") { return .munich }
        if matches(["hamburg"], cities: ["hamburg"], courtType: "clay") { return .hamburg }
        if matchesTour(["atp"]), matches(["geneva", "geneve", "geneva open"], cities: ["geneva", "geneve"], courtType: "clay") { return .geneva }
        if matches(["rosmalen", "s hertogenbosch", "hertogenbosch", "libema open"], cities: ["rosmalen", "s hertogenbosch", "hertogenbosch"], courtType: "grass") { return .rosmalen }
        if matchesTour(["atp"]), matches(["stuttgart", "boss open", "mercedes cup"], cities: ["stuttgart"], courtType: "grass") { return .stuttgartGrass }
        if matchesTour(["atp"]), matches(["mallorca"], cities: ["mallorca", "santa ponsa"], courtType: "grass") { return .mallorca }
        if matches(["eastbourne"], cities: ["eastbourne"], courtType: "grass") { return .eastbourne }
        if matchesTour(["atp"]), matches(["bastad", "nordea open", "swedish open"], cities: ["bastad"], courtType: "clay") { return .bastad }
        if matchesTour(["atp"]), matches(["gstaad", "swiss open"], cities: ["gstaad"], courtType: "clay") { return .gstaad }
        if matchesTour(["atp"]), matches(["umag", "croatia open"], cities: ["umag"], courtType: "clay") { return .umag }
        if matchesTour(["atp"]), matches(["kitzbuhel", "generali open", "austrian open"], cities: ["kitzbuhel"], courtType: "clay") { return .kitzbuhel }
        if matchesTour(["atp"]), matches(["estoril"], cities: ["estoril", "cascais"], courtType: "clay") { return .estoril }
        if matches(["washington", "mubadala citi dc open", "citi open"], cities: ["washington"], courtType: "hard") { return .washington }
        if matchesTour(["atp"]), matches(["los cabos", "abierto de tenis los cabos", "mifel tennis open"], cities: ["los cabos", "cabo san lucas"], courtType: "hard") { return .losCabos }
        if matchesTour(["atp"]), matches(["winston salem"], cities: ["winston salem"], courtType: "hard") { return .winstonSalem }
        if matchesTour(["atp"]), matches(["chengdu"], cities: ["chengdu"], courtType: "hard") { return .chengdu }
        if matchesTour(["atp"]), matches(["hangzhou"], cities: ["hangzhou"], courtType: "hard") { return .hangzhou }
        if matches(["tokyo", "japan open", "toray pan pacific", "pan pacific open"], cities: ["tokyo", "koto"], courtType: "hard") { return .tokyo }
        if matches(["beijing", "china open"], cities: ["beijing"], courtType: "hard") { return .beijing }
        if matchesTour(["atp"]), matches(["almaty"], cities: ["almaty"], courtType: "hard") { return .almaty }
        if matchesTour(["atp"]), matches(["stockholm", "nordic open"], cities: ["stockholm"], courtType: "hard") { return .stockholm }
        if matchesTour(["atp"]), matches(["lyon", "grand prix auvergne rhone alpes", "open parc auvergne rhone alpes"], cities: ["lyon", "decines"], courtType: "hard") { return .lyon }
        if matchesTour(["atp"]), matches(["basel", "swiss indoors"], cities: ["basel"], courtType: "hard") { return .basel }
        if matchesTour(["atp"]), matches(["vienna", "wien", "erste bank open"], cities: ["vienna", "wien"], courtType: "hard") { return .vienna }
        if matchesTour(["atp"]), matches(["brussels", "bruxelles", "european open"], cities: ["brussels", "bruxelles"], courtType: "hard") { return .brussels }
        if matchesTour(["wta"]), matches(["hobart"], cities: ["hobart"], courtType: "hard") { return .hobart }
        if matchesTour(["wta"]), matches(["abu dhabi", "mubadala abu dhabi open"], cities: ["abu dhabi"], courtType: "hard") { return .abuDhabi }
        if matchesTour(["wta"]), matches(["cluj", "transylvania open"], cities: ["cluj", "cluj napoca"], courtType: "hard") { return .cluj }
        if matchesTour(["wta"]), matches(["ostrava"], cities: ["ostrava"], courtType: "hard") { return .ostrava }
        if matchesTour(["wta"]), matches(["merida"], cities: ["merida"], courtType: "hard") { return .merida }
        if matchesTour(["wta"]), matches(["austin", "atx open"], cities: ["austin"], courtType: "hard") { return .austin }
        if matchesTour(["wta"]), matches(["charleston", "credit one charleston open"], cities: ["charleston"], courtType: "clay") { return .charleston }
        if matchesTour(["wta"]), matches(["bogota", "copa colsanitas"], cities: ["bogota"], courtType: "clay") { return .bogota }
        if matchesTour(["wta"]), matches(["linz", "upper austria ladies"], cities: ["linz"], courtType: "clay") { return .linz }
        if matchesTour(["wta"]), matches(["stuttgart", "porsche tennis grand prix"], cities: ["stuttgart"], courtType: "clay") { return .stuttgartClay }
        if matchesTour(["wta"]), matches(["rouen"], cities: ["rouen"], courtType: "clay") { return .rouen }
        if matchesTour(["wta"]), matches(["rabat", "grand prix de son altesse royale la princesse lalla meryem", "morocco open"], cities: ["rabat"], courtType: "clay") { return .rabat }
        if matchesTour(["wta"]), matches(["strasbourg"], cities: ["strasbourg"], courtType: "clay") { return .strasbourg }
        if matchesTour(["wta"]), matches(["berlin"], cities: ["berlin"], courtType: "grass") { return .berlin }
        if matchesTour(["wta"]), matches(["nottingham"], cities: ["nottingham"], courtType: "grass") { return .nottingham }
        if matchesTour(["wta"]), matches(["bad homburg"], cities: ["bad homburg"], courtType: "grass") { return .badHomburg }
        if matchesTour(["wta"]), matches(["athens", "vanda pharmaceuticals athens open"], cities: ["athens"], courtType: "hard") { return .athens }
        if matchesTour(["wta"]), matches(["iasi"], cities: ["iasi"], courtType: "clay") { return .iasi }
        if matchesTour(["wta"]), matches(["prague", "praha"], cities: ["prague", "praha"], courtType: "hard") { return .prague }
        if matchesTour(["wta"]), matches(["memphis"], cities: ["memphis"], courtType: "hard") { return .memphis }
        if matchesTour(["wta"]), matches(["monterrey"], cities: ["monterrey"], courtType: "hard") { return .monterrey }
        if matchesTour(["wta"]), matches(["guadalajara"], cities: ["guadalajara", "zapopan"], courtType: "hard") { return .guadalajara }
        if year == 2026, matchesTour(["wta"]), matches(["sao paulo", "sp open"], cities: ["sao paulo"], courtType: "hard") { return .saoPaulo }
        if matchesTour(["wta"]), matches(["singapore"], cities: ["singapore"], courtType: "hard") { return .singapore }
        if matchesTour(["wta"]), matches(["seoul", "korea open"], cities: ["seoul"], courtType: "hard") { return .seoul }
        if matchesTour(["wta"]), matches(["wuhan"], cities: ["wuhan"], courtType: "hard") { return .wuhan }
        if matchesTour(["wta"]), matches(["ningbo"], cities: ["ningbo"], courtType: "hard") { return .ningbo }
        if matchesTour(["wta"]), matches(["osaka", "japan women s open", "hp open"], cities: ["osaka"], courtType: "hard") { return .osaka }
        if matchesTour(["wta"]), matches(["guangzhou"], cities: ["guangzhou", "nansha"], courtType: "hard") { return .guangzhou }
        return nil
    }

    static func forTournament(_ tournament: Tournament) -> Self? {
        resolve(name: tournament.name, city: tournament.city, surface: tournament.surface,
                year: TournamentCalendarDates.calendar.component(.year, from: tournament.startDate), tour: tournament.tourRaw)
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
        if upper.contains("UNITED CUP") { return "United Cup" }
        if upper.contains("LAVER CUP") { return "Laver Cup" }
        if upper.contains("NEXT GEN") { return "Next Gen Finals" }
        if upper.contains("ATP FINALS") { return "ATP Finals" }
        if upper.contains("WTA FINALS") { return "WTA Finals" }
        if year == 2027 && !upper.contains("125") && !upper.contains("CHALLENGER") && !upper.contains("ITF") {
            let event = name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "en_US_POSIX")).lowercased()
            if tour.uppercased() == "ATP", ["bucharest", "bucuresti", "otopeni", "tiriac open", "romanian open"].contains(where: { event.contains($0) }) {
                return "ATP 250"
            }
            if tour.uppercased() == "WTA", ["sao paulo", "sp open", "manila", "philippine women"].contains(where: { event.contains($0) }) {
                return "WTA 250"
            }
        }
        // Version-scoped categories verified against the official 2027 calendars.
        // Do not infer a level for an unrecognized event or other season.
        if year == 2027, let stadium {
            if tour.uppercased() == "ATP" {
                switch stadium {
                case .brisbane, .hongKong, .auckland, .adelaide, .montpellier, .buenosAires, .delrayBeach, .santiago, .bucharest, .houston, .marrakech, .geneva, .rosmalen, .stuttgartGrass, .mallorca, .eastbourne, .bastad, .gstaad, .umag, .kitzbuhel, .estoril, .losCabos, .winstonSalem, .chengdu, .hangzhou, .almaty, .stockholm, .lyon, .brussels:
                    return "ATP 250"
                case .queens, .halle, .dallas, .rotterdam, .doha, .rio, .acapulco, .dubai, .barcelona, .munich, .hamburg, .washington, .tokyo, .beijing, .basel, .vienna:
                    return "ATP 500"
                case .indianWells, .miami, .monteCarlo, .madrid, .rome, .toronto, .cincinnati, .shanghai, .parisMasters:
                    return "ATP 1000"
                default: break
                }
            } else if tour.uppercased() == "WTA" {
                switch stadium {
                case .auckland, .hongKong, .hobart, .cluj, .ostrava, .austin, .bogota, .rouen, .rabat, .rosmalen, .nottingham, .eastbourne, .athens, .hamburg, .iasi, .prague, .memphis, .saoPaulo, .seoul, .osaka, .guangzhou:
                    return "WTA 250"
                case .brisbane, .adelaide, .abuDhabi, .merida, .charleston, .linz, .stuttgartClay, .strasbourg, .queens, .berlin, .badHomburg, .washington, .monterrey, .guadalajara, .singapore, .ningbo, .tokyo:
                    return "WTA 500"
                case .doha, .dubai, .indianWells, .miami, .madrid, .rome, .montreal, .cincinnati, .beijing, .wuhan:
                    return "WTA 1000"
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
