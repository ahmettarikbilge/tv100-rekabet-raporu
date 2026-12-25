import Foundation
import Vision
import AppKit

let args = CommandLine.arguments
guard args.count >= 3 else {
    fputs("Usage: swift ocr_creatives.swift <input_json> <output_json>\n", stderr)
    exit(1)
}

let inputPath = args[1]
let outputPath = args[2]

let data = try Data(contentsOf: URL(fileURLWithPath: inputPath))
let parsedObj = try JSONSerialization.jsonObject(with: data)
var sites: [[String: Any]] = []
if let arr = parsedObj as? [[String: Any]] {
    sites = arr
} else if let single = parsedObj as? [String: Any] {
    sites = [single]
} else {
    fputs("Invalid JSON\n", stderr)
    exit(1)
}

func recognizeText(at imagePath: String) -> String {
    guard let nsImage = NSImage(contentsOfFile: imagePath),
          let cgImage = nsImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        return ""
    }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["tr-TR", "en-US"]
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    do {
        try handler.perform([request])
        let observations = request.results ?? []
        let lines = observations.compactMap { $0.topCandidates(1).first?.string }
        return lines.joined(separator: " | ")
    } catch {
        return ""
    }
}

var results: [String: String] = [:]
var count = 0
for site in sites {
    guard let ads = site["ads"] as? [[String: Any]] else { continue }
    for ad in ads {
        if let rel = ad["creativeRelPath"] as? String, !rel.isEmpty {
            if results[rel] == nil {
                let text = recognizeText(at: rel)
                results[rel] = text
                count += 1
                if count % 25 == 0 {
                    print("OCR işlendi: \(count) görsel...")
                }
            }
        }
    }
}

let outData = try JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys])
try outData.write(to: URL(fileURLWithPath: outputPath))
print("OCR tamamlandı! Toplam \(count) görsel okundu -> \(outputPath)")
