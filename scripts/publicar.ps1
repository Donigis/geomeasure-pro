# Envia o projeto ao GitHub, que atualiza o site e, por ele, os programas instalados.
# Na primeira vez cria o repositório e liga o GitHub Pages.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$repo = 'geomeasure-pro'

function Confirm-Passo($pergunta) {
    if ((Read-Host "$pergunta (S/N)") -notmatch '^[sS]') { throw 'Cancelado por você. Nada mais foi feito.' }
}
function Test-Silencioso($comando) { cmd /c "$comando >nul 2>&1"; return $LASTEXITCODE -eq 0 }

# 1. Ferramentas do GitHub
foreach ($f in @(@('git', 'Git.Git', 'Git'), @('gh', 'GitHub.cli', 'GitHub CLI'))) {
    if (Get-Command $f[0] -ErrorAction SilentlyContinue) { continue }
    Confirm-Passo "Falta o programa gratuito $($f[2]). Instalar agora?"
    winget install --id $f[1] --exact --source winget
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    if (-not (Get-Command $f[0] -ErrorAction SilentlyContinue)) { throw "O $($f[2]) não foi instalado. Tente abrir este arquivo de novo." }
}

# 2. Entrada na conta, feita por você no navegador
if (-not (Test-Silencioso 'gh auth status --hostname github.com')) {
    Write-Host 'Vai abrir o navegador para você entrar na sua conta do GitHub.'
    gh auth login --hostname github.com --git-protocol https --web --scopes workflow
    if ($LASTEXITCODE) { throw 'A entrada no GitHub não foi concluída.' }
}
gh auth setup-git --hostname github.com
$conta = gh api user | ConvertFrom-Json
if ($LASTEXITCODE -or -not $conta.login) { throw 'Não consegui ler a sua conta do GitHub.' }

# 3. Repositório
if (-not (Test-Path '.git')) {
    git init --initial-branch=main
    if ($LASTEXITCODE) { throw 'Não consegui preparar a pasta.' }
}
# Endereço de e-mail reservado do GitHub: o seu e-mail verdadeiro não aparece no histórico público
git config user.name $conta.login
git config user.email "$($conta.id)+$($conta.login)@users.noreply.github.com"
$remoto = @(git remote) -contains 'origin'
if ($remoto) {
    $destino = gh repo view --json nameWithOwner --jq .nameWithOwner
    if ($LASTEXITCODE) { throw 'Não encontrei o repositório no GitHub.' }
} else {
    $destino = "$($conta.login)/$repo"
    Confirm-Passo "Criar o repositório PÚBLICO github.com/$($destino)? Qualquer pessoa poderá ver o site e o código"
}
$dono, $nome = $destino -split '/'
$site = "https://$($dono.ToLower()).github.io/$nome/"

# 4. O programa instalado passa a procurar versões novas no site
$ini = Join-Path $PWD 'instalador\configuracao.ini'
$texto = [IO.File]::ReadAllText($ini)
$novoTexto = [regex]::Replace($texto, '(?m)^endereco=[^\r\n]*', "endereco=$site")
$refazer = $novoTexto -ne $texto -or -not (Test-Path 'saida\Instalar GeoMeasure Pro.exe')
if ($refazer) { [IO.File]::WriteAllText($ini, $novoTexto, (New-Object Text.UTF8Encoding $true)) }

# 5. Envio
git add --all
if ($LASTEXITCODE) { throw 'Não consegui reunir os arquivos.' }
git diff --cached --quiet
if ($LASTEXITCODE) {
    git commit --quiet -m ('Atualização de ' + (Get-Date -Format 'dd/MM/yyyy HH:mm'))
    if ($LASTEXITCODE) { throw 'Não consegui registrar as mudanças.' }
}
if (-not $remoto) {
    gh repo create $destino --public --source . --remote origin
    if ($LASTEXITCODE) { throw 'Não consegui criar o repositório.' }
}
git push --set-upstream origin main
if ($LASTEXITCODE) { throw 'O envio falhou. Se a mensagem falar em "workflow", rode: gh auth refresh -s workflow' }
if (-not (Test-Silencioso "gh api repos/$destino/pages")) {
    gh api --method POST "repos/$destino/pages" -f build_type=workflow --silent
    if ($LASTEXITCODE) { throw "Ligue o site à mão: github.com/$destino, Settings, Pages, Source: GitHub Actions." }
}

# 6. Instalador: só é refeito quando o endereço do site muda
if ($refazer) {
    & (Join-Path $PSScriptRoot 'criar-instalador.ps1')
}

# 7. Acompanha a publicação deste envio
$commit = git rev-parse HEAD
Write-Host 'Enviado. Aguardando o GitHub atualizar o site (uns 2 minutos)...'
$id = $null
for ($i = 0; $i -lt 10 -and -not $id; $i++) {
    $id = gh run list --commit $commit --limit 1 --json databaseId --jq '.[0].databaseId'
    if (-not $id) { Start-Sleep -Seconds 3 }
}
if ($id) {
    gh run watch $id --exit-status
    if ($LASTEXITCODE) { throw "A publicação falhou. Veja o motivo em github.com/$destino/actions" }
}
Write-Host "`nPronto! Site: $site" -ForegroundColor Green
