$token = "REDACTED-REVOKED-GITHUB-TOKEN"
$releaseId = "483737148"
$headers = @{
    "Authorization" = "Bearer $token"
    "Accept" = "application/vnd.github+json"
    "X-GitHub-Api-Version" = "2022-11-28"
}

try {
    Invoke-RestMethod -Uri "https://api.github.com/repos/theSideQuestNPC/WatchWave/releases/$releaseId" -Method Delete -Headers $headers
    Write-Output "Release 2.2.6.2 deleted successfully!"
} catch {
    Write-Output "Error: $_"
}
