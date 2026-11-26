// Every page of a PDF side by side in one PNG, to look at a saved file: swift pdfpages.swift <file.pdf> <out.png>
import PDFKit
import AppKit
let args = CommandLine.arguments
let doc = PDFDocument(url: URL(fileURLWithPath: args[1]))!
let out = args[2]
// All pages side by side in one strip, so one picture shows the whole file.
let n = doc.pageCount
let w: CGFloat = 400, h: CGFloat = 566
let img = NSImage(size: NSSize(width: w * CGFloat(n) + CGFloat(n - 1) * 10, height: h))
img.lockFocus()
NSColor.gray.setFill(); NSRect(x: 0, y: 0, width: img.size.width, height: h).fill()
for i in 0..<n {
  let t = doc.page(at: i)!.thumbnail(of: NSSize(width: w, height: h), for: .mediaBox)
  t.draw(in: NSRect(x: CGFloat(i) * (w + 10), y: 0, width: w, height: h))
}
img.unlockFocus()
let rep = NSBitmapImageRep(data: img.tiffRepresentation!)!
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("pages", n)
