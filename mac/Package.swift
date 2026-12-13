// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "Leafmark",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "Leafmark",
            path: "Sources/Leafmark"
        ),
    ]
)
