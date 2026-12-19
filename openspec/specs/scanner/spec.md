# Scanner Specification

## Purpose
Сканер распознаёт коды на устройстве и сохраняет локальную историю.

## Requirements

### Requirement: Photo comparison
The scanner SHALL compare Medium, ZXing, Very High and Turbo 8 on the same photo in comparison mode.

#### Scenario: Report a clear QR code
- **WHEN** a user selects «Сравнить» and opens a clear QR image
- **THEN** the dialog shows the decoded value and a result for each of the four engines

### Requirement: Local history
The scanner SHALL store up to 20 distinct format and value pairs locally.

#### Scenario: Duplicate
- **WHEN** the same QR code is read twice and the page is reloaded
- **THEN** exactly one entry for that code remains

#### Scenario: Clear history
- **WHEN** a user clears history and reloads the scanner
- **THEN** the list stays empty and the clear button is hidden
