import Foundation
import Testing
import UIKit
@testable import Match_Point

@MainActor
struct TournamentStadiumTests {
    @Test func JanuaryVenuesResolveIndividually() {
        #expect(TournamentStadium.resolve(name: "ATP Brisbane", city: "Brisbane", surface: "Hard", year: 2027) == .brisbane)
        #expect(TournamentStadium.resolve(name: "Hong Kong Tennis Open", city: "Hong Kong", surface: "Hard", year: 2027) == .hongKong)
        #expect(TournamentStadium.resolve(name: "ASB Classic", city: "Auckland", surface: "Hardcourt", year: 2027) == .auckland)
        #expect(TournamentStadium.resolve(name: "Adelaide International", city: "Adelaide", surface: "Hard", year: 2027) == .adelaide)
    }

    @Test func surfaceCityAndSeasonPreventIncorrectArtwork() {
        #expect(TournamentStadium.resolve(name: "ATP Paris", city: "Paris", surface: "Hard", year: 2027) == .parisMasters)
        #expect(TournamentStadium.resolve(name: "Roland-Garros", city: "Paris", surface: "Clay", year: 2027) == .rolandGarros)
        #expect(TournamentStadium.resolve(name: "ATP Paris", city: "Paris", surface: "Clay", year: 2027) == nil)
        #expect(TournamentStadium.resolve(name: "Brisbane International", city: "Sydney", surface: "Hard", year: 2027) == nil)
        #expect(TournamentStadium.resolve(name: "Brisbane Challenger", city: "Brisbane", surface: "Hard", year: 2027) == nil)
        #expect(TournamentStadium.resolve(name: "Australian Open", city: "Melbourne", surface: "Hard", year: 1985) == nil)
        #expect(TournamentStadium.resolve(name: "Unknown Tournament", city: "TBD", surface: "Hard", year: 2027) == nil)
    }

    @Test func verifiedCategoryIsSeasonAndTourSpecific() {
        #expect(TournamentCardMetadata.category(name: "Brisbane", tour: "ATP", isMajor: false, stadium: .brisbane, year: 2027) == "ATP 250")
        #expect(TournamentCardMetadata.category(name: "Brisbane", tour: "WTA", isMajor: false, stadium: .brisbane, year: 2027) == "WTA 500")
        #expect(TournamentCardMetadata.category(name: "Brisbane", tour: "WTA", isMajor: false, stadium: .brisbane, year: 2028) == "WTA")
        #expect(TournamentCardMetadata.category(name: "WTA 1000 Beijing", tour: "WTA", isMajor: false) == "WTA 1000")
        #expect(TournamentCardMetadata.category(name: "Wimbledon", tour: "WTA", isMajor: true) == "Grand Slam")
    }

    @Test func periodStatusUsesProviderCalendarDays() throws {
        let calendar = TournamentCalendarDates.calendar
        let start = try #require(calendar.date(from: DateComponents(year: 2027, month: 1, day: 4)))
        let end = try #require(calendar.date(byAdding: .day, value: 6, to: start))
        let before = try #require(calendar.date(byAdding: .day, value: -1, to: start))
        let after = try #require(calendar.date(byAdding: .day, value: 1, to: end))
        #expect(TournamentCardMetadata.CalendarStatus.resolve(start: start, end: end, now: before, calendar: calendar) == .upcoming)
        #expect(TournamentCardMetadata.CalendarStatus.resolve(start: start, end: end, now: end.addingTimeInterval(86_000), calendar: calendar) == .current)
        #expect(TournamentCardMetadata.CalendarStatus.resolve(start: start, end: end, now: after, calendar: calendar) == .ended)
        #expect(TournamentCardMetadata.CalendarStatus.resolve(start: end, end: start, now: start, calendar: calendar) == .unconfirmed)
    }

    @Test func allEditorialAssetsAreBundledAndDistinct() throws {
        var names = Set<String>()
        for venue in TournamentStadium.allCases {
            #expect(names.insert(venue.assetName).inserted)
            let image = try #require(UIImage(named: venue.assetName))
            #expect(image.size.width > 100)
            #expect(image.size.height > 100)
        }
        #expect(names.count == 18)
    }
}
