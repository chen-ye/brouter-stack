Write-Host "Downloading sample segment (Hamburg/Berlin area) for testing..."
$url = "https://brouter.de/brouter/segments4/E10_N50.rd5"
$output = "segments/E10_N50.rd5"

Invoke-WebRequest -Uri $url -OutFile $output
Write-Host "Download complete: $output"
