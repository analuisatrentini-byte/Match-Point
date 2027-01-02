//
//  Match_PointUITestsLaunchTests.swift
//  Match PointUITests
//
//  Created by Ana Luisa Bittencourt on 26/03/26.
//

import XCTest

final class Match_PointUITestsLaunchTests: XCTestCase {

    override class var runsForEachTargetApplicationUIConfiguration: Bool {
        #if MATCH_TIME_AUDIT_STAGING
        // The scaffold otherwise repeats this identical smoke test for the
        // entire product of supported languages, themes and text sizes.
        // Staging still runs every functional XCTest and explicit visual cases.
        false
        #else
        true
        #endif
    }

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testLaunch() throws {
        let app = XCUIApplication()
        app.launch()

        // Insert steps here to perform after app launch but before taking a screenshot,
        // such as logging into a test account or navigating somewhere in the app

        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = "Launch Screen"
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
