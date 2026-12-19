// Files only opened and saved: Save must write back exactly what was opened, whatever the
// editor makes of it. Each is small but shaped the way the format is written in the wild.
const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="e2e" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Walk</name><trkseg>
    <trkpt lat="48.8566" lon="2.3522"><ele>35</ele></trkpt>
    <trkpt lat="48.8570" lon="2.3530"><ele>36</ele></trkpt>
  </trkseg></trk>
</gpx>
`;
const KML = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Spot</name><Point><coordinates>2.3522,48.8566,0</coordinates></Point></Placemark></Document></kml>
`;

export const pristine = [
  ["data.json", '{\n    "name": "e2e",\n    "list": [1, 2, 3],\n    "nested": {"a": true}\n}\n'],
  ["places.geojson", '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"Spot"},"geometry":{"type":"Point","coordinates":[2.3522,48.8566]}}]}'],
  ["walk.gpx", GPX],
  ["spot.kml", KML],
  ["subs.srt", "1\r\n00:00:01,000 --> 00:00:02,500\r\nHello there.\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nSecond line.\r\n"],
  ["subs.vtt", "WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHello there.\n\n00:00:03.000 --> 00:00:04.000\nSecond line.\n"],
  ["config.yaml", "# settings\nname: e2e\nitems:\n  - one\n  - two\n"],
  ["config.toml", "# settings\nname = \"e2e\"\n\n[section]\nvalue = 3\n"],
  ["page.html", "<!DOCTYPE html>\n<html>\n<head><title>Page</title></head>\n<body>\n<p>Hello <b>there</b>.</p>\n</body>\n</html>\n"],
  ["data.xml", '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n  <item id="1">One</item>\n</root>\n'],
  ["paper.tex", "\\documentclass{article}\n\\begin{document}\nHello, \\textbf{world}.\n\\end{document}\n"],
  ["table.tsv", "Item\tCost\nPaper\t12\nInk\t30\n"],
  ["meeting.ics", "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//e2e//EN\r\nBEGIN:VEVENT\r\nUID:1@e2e\r\nDTSTAMP:20261219T090000Z\r\nDTSTART:20261220T090000Z\r\nDTEND:20261220T100000Z\r\nSUMMARY:Meeting\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"],
  ["contact.vcf", "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ann Example\r\nN:Example;Ann;;;\r\nEMAIL:ann@example.com\r\nEND:VCARD\r\n"],
  ["drawing.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40" fill="teal"/></svg>\n'],
  ["notes.org", "* Heading\nSome text.\n** Sub\n- item\n"],
  ["notes.adoc", "= Title\n\nA paragraph.\n\n* item\n"],
  ["notes.rst", "Title\n=====\n\nA paragraph.\n"],
  ["mixed.txt", "lf line\nCRLF line\r\nCR line\rend\n"],
  ["latin1.txt", Uint8Array.from([0x63, 0x61, 0x66, 0xe9, 0x0a])], // "café" in Windows-1252
  ["bom.txt", Uint8Array.from([0xef, 0xbb, 0xbf, 0x68, 0x69, 0x0a])],
];
