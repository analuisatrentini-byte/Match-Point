import Foundation
import Testing
@testable import Match_Point

@Suite(.serialized)
struct CalendarCompetitionTests {
    @MainActor
    @Test func tournamentCalendarPreservesDatesAcrossSeasonsAndTimeZones() throws {
        let calendar = TournamentCalendarDates.calendar
        let start = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 29)))
        let end = try #require(calendar.date(from: DateComponents(year: 2027, month: 1, day: 3)))
        #expect(TournamentCalendarDates.overlaps(start, end, year: 2026, month: 12))
        #expect(TournamentCalendarDates.overlaps(start, end, year: 2027, month: 1))
        #expect(!TournamentCalendarDates.overlaps(start, end, year: 2027, month: 2))
        #expect(TournamentCalendarDates.firstVisibleMonth(start, in: 2027) == 1)
        for zone in ["Pacific/Auckland", "America/Sao_Paulo", "America/Los_Angeles"] {
            var device = Calendar(identifier: .gregorian)
            device.timeZone = try #require(TimeZone(identifier: zone))
            let dates = try #require(TournamentCalendarDates.deviceDates(start, end, device: device))
            #expect(device.component(.day, from: dates.0) == 29)
            #expect(device.component(.month, from: dates.0) == 12)
            #expect(device.component(.day, from: dates.1) == 4)
            #expect(device.component(.month, from: dates.1) == 1)
        }
    }

    @MainActor
    @Test func competitiveResponseKeepsVerifiableServerState() throws {
        // Synthetic JSON contract fixture, not live competition data.
        let json = """
        {"submission":{"version":2,"choices":{"winner":"p2"},"locked":true,"outcomes":{"winner":"p2"},"points":50}}
        """
        let response = try JSONDecoder().decode(FanCompetitionView.SubmissionResponse.self, from: Data(json.utf8))
        let submission = try #require(response.submission)
        #expect(submission.version == 2)
        #expect(submission.locked == true)
        #expect(submission.points == 50)
        #expect(submission.outcomes?["winner"] == "p2")
        if case .prediction(let choices) = submission.choices {
            #expect(choices["winner"] == "p2")
        } else {
            Issue.record("Expected prediction choices")
        }
    }
}
