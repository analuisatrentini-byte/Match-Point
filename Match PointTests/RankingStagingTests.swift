import Foundation
import Testing
import SwiftData
@testable import Match_Point

// The dedicated staging build must execute this real integration test even
// if Xcode does not forward the launch scheme environment to the test host.
// Ordinary builds remain opt-in. No provider key is in the app.
private nonisolated func rankingStagingIntegrationEnabled() -> Bool {
    #if MATCH_TIME_AUDIT_STAGING
    return true
    #else
    return ProcessInfo.processInfo.environment["MATCH_POINT_BACKEND_PROXY_URL"] == "https://match-time-ranking-staging.onrender.com/tennis"
    #endif
}

@Suite(.serialized, .enabled(if: rankingStagingIntegrationEnabled()))
struct RankingStagingTests {
    @MainActor
    @Test func fetchAndPersistRealStagingRankings() async throws {
        let base = try #require(URL(string: "https://match-time-ranking-staging.onrender.com/tennis"))
        let api = TennisAPI(baseURL: base)
        let schema = Schema([Player.self, Tournament.self, TennisMatch.self, RankingEntry.self,
                             UserProfile.self, PointBet.self, SocialPost.self, MatchPoll.self])
        let configuration = ModelConfiguration(schema: schema, isStoredInMemoryOnly: true, cloudKitDatabase: .none)
        let container = try ModelContainer(for: schema, configurations: [configuration])
        let context = ModelContext(container)
        for tour in ["ATP", "WTA"] {
            let rows = try await api.rankings(tour: tour)
            #expect(rows.count >= 100)
            #expect(Set(rows.map(\.id)).count == rows.count)
            #expect(rows.contains { $0.rank == 1 && $0.points > 0 })
            #expect(rows.allSatisfy { $0.tour == tour && $0.rank > 0 && $0.points >= 0 && !$0.playerName.isEmpty })
            for row in rows.sorted(by: { $0.rank < $1.rank }).prefix(100) {
                let player = Player.upsert(from: PlayerDTO(id: row.playerId, name: row.playerName,
                        nationality: row.nationality, tour: row.tour, birthDate: nil), in: context)
                _ = RankingEntry.upsert(from: row, playersById: [row.playerId: player], in: context)
            }
        }
        try context.save()
        let persisted = try context.fetch(FetchDescriptor<RankingEntry>())
        #expect(persisted.filter { $0.tourRaw == "ATP" }.count == 100)
        #expect(persisted.filter { $0.tourRaw == "WTA" }.count == 100)
        #expect(persisted.allSatisfy { $0.player != nil })
    }
}
