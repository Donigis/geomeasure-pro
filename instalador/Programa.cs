// Programa instalado: serve a pasta "app" neste computador e abre a janela.
// Não contém nada do GeoMeasure em si, por isso não precisa mudar quando os arquivos mudam.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

static class Programa
{
    // Os projetos salvos pertencem a este endereço: não mudar a porta
    const int Porta = 47815;
    static readonly string Url = "http://localhost:" + Porta + "/";
    static readonly string Raiz = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string App = Path.Combine(Raiz, "app");
    static string dados = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "GeoMeasure Pro", "dados");

    [STAThread]
    static void Main(string[] args)
    {
        bool semJanela = args.Contains("/semjanela"); // usado nos testes
        foreach (string a in args)
            if (a.StartsWith("/dados=")) dados = a.Substring(7);

        Application.EnableVisualStyles();
        bool primeiro;
        using (new Mutex(true, "GeoMeasurePro-Programa", out primeiro))
        {
            if (!primeiro)
            {
                AbrirJanela();
                return;
            }
            try { Atualizador.Executar(Raiz, App); }
            catch (Exception e) { Registrar("Atualização não concluída: " + e.Message); }

            if (!File.Exists(Path.Combine(App, "index.html")))
            {
                Avisar("Os arquivos do programa não foram encontrados na pasta:\n" + App + "\n\nInstale novamente.");
                return;
            }

            HttpListener servidor = new HttpListener();
            servidor.Prefixes.Add(Url);
            try { servidor.Start(); }
            catch (HttpListenerException)
            {
                Avisar("Outro programa está usando o endereço " + Url + ". Reinicie o computador e tente de novo.");
                return;
            }
            Thread t = new Thread(delegate() { Atender(servidor); });
            t.IsBackground = true;
            t.Start();

            if (semJanela) { Thread.Sleep(Timeout.Infinite); return; }
            // Na primeira vez o navegador leva alguns segundos preparando o perfil, com a janela em branco
            bool primeiraVez = !Directory.Exists(dados);
            Process janela = AbrirJanela();
            if (primeiraVez && janela != null) EsperarPrimeiraAbertura(janela);
            if (janela != null) janela.WaitForExit();
            else IconeNaBandeja();
        }
    }

    static void Avisar(string texto)
    {
        MessageBox.Show(texto, "GeoMeasure Pro", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }

    public static void Registrar(string texto)
    {
        try { File.AppendAllText(Path.Combine(Raiz, "registro.txt"), DateTime.Now.ToString("s") + "  " + texto + "\r\n"); }
        catch { }
    }

    /// Abre em janela própria (Edge ou Chrome). Sem eles, usa o navegador padrão e devolve null.
    static Process AbrirJanela()
    {
        foreach (string nome in new[] { "msedge.exe", "chrome.exe" })
        {
            foreach (RegistryKey raiz in new[] { Registry.CurrentUser, Registry.LocalMachine })
            {
                using (RegistryKey k = raiz.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\" + nome))
                {
                    string exe = k == null ? null : k.GetValue(null) as string;
                    if (string.IsNullOrEmpty(exe) || !File.Exists(exe.Trim('"'))) continue;
                    Directory.CreateDirectory(dados);
                    ProcessStartInfo p = new ProcessStartInfo(exe.Trim('"'),
                        "--app=" + Url + " --user-data-dir=\"" + dados +
                        "\" --no-first-run --no-default-browser-check --disable-background-mode --window-size=1280,800");
                    p.UseShellExecute = false;
                    return Process.Start(p);
                }
            }
        }
        Process.Start(Url);
        return null;
    }

    static volatile bool paginaPedida;

    static void EsperarPrimeiraAbertura(Process janela)
    {
        using (Form aviso = Atualizador.Aviso("Preparando a primeira abertura..."))
        {
            aviso.TopMost = true;
            aviso.Show();
            for (int i = 0; i < 600 && !paginaPedida && !janela.HasExited; i++)
            {
                Application.DoEvents();
                Thread.Sleep(50);
            }
        }
    }

    static void IconeNaBandeja()
    {
        using (NotifyIcon icone = new NotifyIcon())
        {
            icone.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            icone.Text = "GeoMeasure Pro";
            icone.ContextMenu = new ContextMenu(new[] {
                new MenuItem("Abrir", delegate { Process.Start(Url); }),
                new MenuItem("Sair", delegate { Application.Exit(); })
            });
            icone.Visible = true;
            icone.ShowBalloonTip(5000, "GeoMeasure Pro", "O programa abriu no navegador. Para encerrar, use este ícone.", ToolTipIcon.Info);
            Application.Run();
        }
    }

    static readonly Dictionary<string, string> Tipos = new Dictionary<string, string> {
        { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" },
        { ".css", "text/css; charset=utf-8" }, { ".json", "application/json; charset=utf-8" },
        { ".webmanifest", "application/manifest+json; charset=utf-8" },
        { ".svg", "image/svg+xml" }, { ".png", "image/png" }, { ".jpg", "image/jpeg" },
        { ".woff2", "font/woff2" }, { ".ico", "image/x-icon" }
    };

    static void Atender(HttpListener servidor)
    {
        while (servidor.IsListening)
        {
            HttpListenerContext c;
            try { c = servidor.GetContext(); }
            catch { return; }
            ThreadPool.QueueUserWorkItem(delegate { Responder(c); });
        }
    }

    static void Responder(HttpListenerContext c)
    {
        try
        {
            string pedido = Uri.UnescapeDataString(c.Request.Url.AbsolutePath).TrimStart('/');
            if (pedido == "") { pedido = "index.html"; paginaPedida = true; }
            if (pedido == "sw.js") pedido = "sw-local.js";
            string arquivo = Caminhos.Dentro(App, pedido);
            c.Response.Headers["Cache-Control"] = "no-cache";
            c.Response.Headers["X-Content-Type-Options"] = "nosniff";
            if (arquivo == null || !File.Exists(arquivo)) c.Response.StatusCode = 404;
            else
            {
                byte[] b = File.ReadAllBytes(arquivo);
                string tipo;
                c.Response.ContentType = Tipos.TryGetValue(Path.GetExtension(arquivo).ToLowerInvariant(), out tipo)
                    ? tipo : "application/octet-stream";
                c.Response.ContentLength64 = b.Length;
                if (c.Request.HttpMethod != "HEAD") c.Response.OutputStream.Write(b, 0, b.Length);
            }
        }
        catch { }
        finally { try { c.Response.Close(); } catch { } }
    }
}

static class Caminhos
{
    /// Caminho completo de "relativo" se ele ficar dentro de "pasta"; senão, null
    public static string Dentro(string pasta, string relativo)
    {
        try
        {
            string cheio = Path.GetFullPath(Path.Combine(pasta, relativo.Replace('/', '\\')));
            return cheio.StartsWith(pasta.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase) ? cheio : null;
        }
        catch { return null; }
    }
}

class ArquivoVersao { public string caminho { get; set; } public string sha256 { get; set; } }
class Versao { public long criado { get; set; } public List<ArquivoVersao> arquivos { get; set; } }

/// Troca a pasta "app" pela versão publicada, quando houver uma mais nova.
static class Atualizador
{
    class Cliente : WebClient
    {
        public int Espera;
        protected override WebRequest GetWebRequest(Uri u)
        {
            WebRequest r = base.GetWebRequest(u);
            r.Timeout = Espera;
            return r;
        }
    }

    public static void Executar(string raiz, string app)
    {
        string novo = Path.Combine(raiz, "app.novo");
        string antigo = Path.Combine(raiz, "app.antigo");
        // Queda de energia no meio da troca: volta ao que funcionava
        if (!Directory.Exists(app) && Directory.Exists(antigo)) Directory.Move(antigo, app);

        Dictionary<string, string> cfg = Config(Path.Combine(raiz, "configuracao.ini"));
        string endereco;
        if (!cfg.TryGetValue("endereco", out endereco) || endereco == "") return;
        if (cfg.ContainsKey("atualizar") && cfg["atualizar"].ToLowerInvariant() != "sim") return;

        Uri origem = new Uri(endereco.EndsWith("/") || endereco.EndsWith("\\") ? endereco : endereco + "/");
        if (origem.Scheme != "https" && !origem.IsFile && !origem.IsLoopback)
            throw new Exception("o endereço precisa começar com https://");
        ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2

        string texto;
        using (Cliente web = new Cliente { Espera = 4000, Encoding = System.Text.Encoding.UTF8 })
        {
            // O número no fim evita receber uma cópia antiga guardada no caminho
            Uri lista = new Uri(origem, origem.IsFile ? "versao.json" : "versao.json?t=" + DateTime.Now.Ticks);
            try { texto = web.DownloadString(lista); }
            catch (WebException) { return; } // sem internet: abre a versão instalada
        }
        Versao remota = Ler(texto);
        string arquivoLocal = Path.Combine(app, "versao.json");
        if (File.Exists(arquivoLocal))
        {
            Versao local = Ler(File.ReadAllText(arquivoLocal));
            if (remota.criado <= local.criado) return;
            if (MudadoAMao(app, local))
            {
                Programa.Registrar("Há versão nova, mas a pasta app foi alterada à mão e não será trocada.");
                return;
            }
        }
        if (remota.arquivos == null || !remota.arquivos.Any(a => a.caminho == "index.html"))
            throw new Exception("lista de arquivos inválida");

        using (Form aviso = Aviso("Baixando a versão nova..."))
        {
            aviso.Show();
            Application.DoEvents();
            if (Directory.Exists(novo)) Directory.Delete(novo, true);
            using (Cliente web = new Cliente { Espera = 20000 })
            {
                foreach (ArquivoVersao a in remota.arquivos)
                {
                    string destino = Caminhos.Dentro(novo, a.caminho);
                    if (destino == null) throw new Exception("caminho inválido: " + a.caminho);
                    Directory.CreateDirectory(Path.GetDirectoryName(destino));
                    string atual = Caminhos.Dentro(app, a.caminho);
                    if (File.Exists(atual) && Hash(atual) == a.sha256) File.Copy(atual, destino);
                    else web.DownloadFile(new Uri(origem, Uri.EscapeUriString(a.caminho)), destino);
                    if (Hash(destino) != a.sha256) throw new Exception("arquivo incompleto: " + a.caminho);
                    Application.DoEvents();
                }
            }
            File.WriteAllText(Path.Combine(novo, "versao.json"), texto);
            if (Directory.Exists(antigo)) Directory.Delete(antigo, true);
            if (Directory.Exists(app)) Directory.Move(app, antigo);
            try { Directory.Move(novo, app); }
            catch
            {
                if (!Directory.Exists(app) && Directory.Exists(antigo)) Directory.Move(antigo, app);
                throw;
            }
            if (Directory.Exists(antigo)) Directory.Delete(antigo, true);
            Programa.Registrar("Atualizado.");
        }
    }

    static bool MudadoAMao(string app, Versao v)
    {
        int total = Directory.GetFiles(app, "*", SearchOption.AllDirectories).Length - 1; // menos versao.json
        if (total != v.arquivos.Count) return true;
        return v.arquivos.Any(a =>
        {
            string f = Caminhos.Dentro(app, a.caminho);
            return f == null || !File.Exists(f) || Hash(f) != a.sha256;
        });
    }

    static Versao Ler(string texto) { return new JavaScriptSerializer().Deserialize<Versao>(texto.TrimStart('\uFEFF')); }

    static string Hash(string arquivo)
    {
        using (SHA256 s = SHA256.Create())
        using (FileStream f = File.OpenRead(arquivo))
            return BitConverter.ToString(s.ComputeHash(f)).Replace("-", "").ToLowerInvariant();
    }

    static Dictionary<string, string> Config(string arquivo)
    {
        Dictionary<string, string> d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (!File.Exists(arquivo)) return d;
        foreach (string linha in File.ReadAllLines(arquivo))
        {
            int i = linha.IndexOf('=');
            if (i > 0 && !linha.TrimStart().StartsWith(";")) d[linha.Substring(0, i).Trim()] = linha.Substring(i + 1).Trim();
        }
        return d;
    }

    public static Form Aviso(string texto)
    {
        Form f = new Form {
            Text = "GeoMeasure Pro", ClientSize = new Size(320, 80), ControlBox = false,
            FormBorderStyle = FormBorderStyle.FixedDialog, StartPosition = FormStartPosition.CenterScreen
        };
        f.Controls.Add(new Label {
            Text = texto, Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter, Font = new Font("Segoe UI", 10)
        });
        return f;
    }
}
