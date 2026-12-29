// Instalador e desinstalador. Instala só para o usuário atual, sem pedir senha de administrador.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

static class Instalador
{
    const string Nome = "GeoMeasure Pro";
    const string Exe = "GeoMeasure Pro.exe";
    const string Remover = "Desinstalar.exe";
    const string Chave = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\GeoMeasurePro";

    static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Menu = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), Nome);
    static readonly string AtalhoMesa = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), Nome + ".lnk");

    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        bool silencioso = args.Contains("/silencioso");
        string pasta = args.Where(a => a.StartsWith("/pasta=")).Select(a => a.Substring(7)).FirstOrDefault();
        string eu = Assembly.GetExecutingAssembly().Location;
        try
        {
            if (args.Contains("/desinstalar") || Path.GetFileName(eu).Equals(Remover, StringComparison.OrdinalIgnoreCase))
                return Desinstalar(eu, pasta, silencioso);
            if (silencioso)
            {
                Instalar(pasta ?? PastaPadrao(), true);
                return 0;
            }
            Application.Run(new Tela(pasta ?? PastaPadrao()));
            return 0;
        }
        catch (Exception e)
        {
            if (silencioso) Console.Error.WriteLine(e);
            else MessageBox.Show(e.Message, Nome, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static string PastaPadrao()
    {
        using (RegistryKey k = Registry.CurrentUser.OpenSubKey(Chave))
        {
            string anterior = k == null ? null : k.GetValue("InstallLocation") as string;
            return string.IsNullOrEmpty(anterior) ? Path.Combine(Local, "Programs", Nome) : anterior;
        }
    }

    public static void Instalar(string pasta, bool atalhoMesa)
    {
        pasta = Path.GetFullPath(pasta);
        Directory.CreateDirectory(pasta);
        ExigirFechado(pasta);

        // Reinstalação: a pasta app atual vira cópia, para não perder arquivos alterados à mão
        string app = Path.Combine(pasta, "app");
        string anterior = Path.Combine(pasta, "app.anterior");
        if (Directory.Exists(app))
        {
            if (Directory.Exists(anterior)) Directory.Delete(anterior, true);
            Directory.Move(app, anterior);
        }

        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("pacote.zip"))
        using (ZipArchive zip = new ZipArchive(s))
        {
            foreach (ZipArchiveEntry e in zip.Entries)
            {
                if (e.Name == "") continue;
                string destino = Path.GetFullPath(Path.Combine(pasta, e.FullName));
                if (!destino.StartsWith(pasta.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                if (e.FullName == "configuracao.ini" && TemEndereco(destino)) continue; // mantém a escolha do usuário
                Directory.CreateDirectory(Path.GetDirectoryName(destino));
                e.ExtractToFile(destino, true);
            }
        }
        string remover = Path.Combine(pasta, Remover);
        File.Copy(Assembly.GetExecutingAssembly().Location, remover, true);

        string exe = Path.Combine(pasta, Exe);
        Directory.CreateDirectory(Menu);
        Atalho(Path.Combine(Menu, Nome + ".lnk"), exe, pasta);
        Atalho(Path.Combine(Menu, "Pasta de arquivos do GeoMeasure.lnk"), pasta, pasta);
        Atalho(Path.Combine(Menu, "Desinstalar GeoMeasure Pro.lnk"), remover, pasta);
        if (atalhoMesa) Atalho(AtalhoMesa, exe, pasta);

        using (RegistryKey k = Registry.CurrentUser.CreateSubKey(Chave))
        {
            k.SetValue("DisplayName", Nome);
            k.SetValue("DisplayIcon", exe);
            k.SetValue("InstallLocation", pasta);
            k.SetValue("UninstallString", "\"" + remover + "\"");
            k.SetValue("NoModify", 1);
            k.SetValue("NoRepair", 1);
        }
    }

    static bool TemEndereco(string ini)
    {
        return File.Exists(ini) && File.ReadAllLines(ini)
            .Select(l => l.Replace(" ", ""))
            .Any(l => l.StartsWith("endereco=", StringComparison.OrdinalIgnoreCase) && l.Length > 9);
    }

    static void ExigirFechado(string pasta)
    {
        string exe = Path.Combine(pasta, Exe);
        if (!File.Exists(exe)) return;
        try { using (File.Open(exe, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { } }
        catch (IOException) { throw new Exception("O GeoMeasure Pro está aberto. Feche-o e tente de novo."); }
    }

    static void Atalho(string arquivo, string alvo, string pasta)
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic a = shell.CreateShortcut(arquivo);
        a.TargetPath = alvo;
        a.WorkingDirectory = pasta;
        a.Save();
    }

    static int Desinstalar(string eu, string pasta, bool silencioso)
    {
        if (pasta == null)
        {
            // O executável não consegue apagar a si mesmo: continua a partir de uma cópia temporária
            pasta = Path.GetDirectoryName(eu);
            if (!silencioso && MessageBox.Show("Remover o GeoMeasure Pro deste computador?", Nome,
                    MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
            ExigirFechado(pasta);
            string copia = Path.Combine(Path.GetTempPath(), "GeoMeasure-remover-" + Guid.NewGuid().ToString("N") + ".exe");
            File.Copy(eu, copia);
            Process.Start(new ProcessStartInfo(copia,
                "/desinstalar " + (silencioso ? "/silencioso " : "") + "\"/pasta=" + pasta + "\"") { UseShellExecute = false });
            return 0;
        }

        System.Threading.Thread.Sleep(800);
        ExigirFechado(pasta);
        // Apaga só o que o instalador e o programa criaram
        foreach (string d in new[] { "app", "app.anterior", "app.novo", "app.antigo" })
        {
            string p = Path.Combine(pasta, d);
            if (Directory.Exists(p)) Directory.Delete(p, true);
        }
        foreach (string f in new[] { Exe, Remover, "configuracao.ini", "registro.txt", "LEIA-ME.txt" })
            File.Delete(Path.Combine(pasta, f));
        if (Directory.Exists(pasta) && !Directory.EnumerateFileSystemEntries(pasta).Any()) Directory.Delete(pasta);

        File.Delete(AtalhoMesa);
        foreach (string f in new[] { Nome, "Pasta de arquivos do GeoMeasure", "Desinstalar GeoMeasure Pro" })
            if (Directory.Exists(Menu)) File.Delete(Path.Combine(Menu, f + ".lnk"));
        if (Directory.Exists(Menu) && !Directory.EnumerateFileSystemEntries(Menu).Any()) Directory.Delete(Menu);
        Registry.CurrentUser.DeleteSubKeyTree(Chave, false);

        if (silencioso) return 0;
        string dados = Path.Combine(Local, Nome, "dados");
        if (Directory.Exists(dados) && MessageBox.Show(
                "O programa foi removido.\n\nApagar também os terrenos salvos neste computador? Isso não pode ser desfeito.",
                Nome, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
            Directory.Delete(dados, true);
        else
            MessageBox.Show("Pronto. O GeoMeasure Pro foi removido.", Nome);
        return 0;
    }

    class Tela : Form
    {
        public Tela(string pastaInicial)
        {
            Text = "Instalar " + Nome;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Font = new Font("Segoe UI", 9.75f);
            AutoScaleMode = AutoScaleMode.Dpi;
            ClientSize = new Size(500, 250);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;

            Label titulo = new Label { Text = "Instalar o GeoMeasure Pro", Font = new Font("Segoe UI", 15, FontStyle.Bold), Location = new Point(20, 18), AutoSize = true };
            Label rotulo = new Label { Text = "Pasta do programa:", Location = new Point(22, 68), AutoSize = true };
            TextBox pasta = new TextBox { Text = pastaInicial, Location = new Point(25, 92), Width = 350 };
            Button procurar = new Button { Text = "Escolher...", Location = new Point(383, 90), Size = new Size(94, 28) };
            CheckBox mesa = new CheckBox { Text = "Criar atalho na área de trabalho", Checked = true, Location = new Point(25, 130), AutoSize = true };
            Label estado = new Label { Location = new Point(22, 164), Size = new Size(455, 24) };
            Button instalar = new Button { Text = "Instalar", Location = new Point(367, 200), Size = new Size(110, 34) };
            bool pronto = false;

            procurar.Click += delegate
            {
                using (FolderBrowserDialog d = new FolderBrowserDialog())
                    if (d.ShowDialog(this) == DialogResult.OK) pasta.Text = Path.Combine(d.SelectedPath, Nome);
            };
            instalar.Click += delegate
            {
                if (pronto)
                {
                    Process.Start(Path.Combine(pasta.Text, Exe));
                    Close();
                    return;
                }
                instalar.Enabled = false;
                estado.Text = "Instalando...";
                Refresh();
                try
                {
                    Instalador.Instalar(pasta.Text, mesa.Checked);
                    pronto = true;
                    estado.Text = "Instalado com sucesso.";
                    instalar.Text = "Abrir agora";
                    pasta.Enabled = procurar.Enabled = mesa.Enabled = false;
                }
                catch (Exception erro)
                {
                    estado.Text = "";
                    MessageBox.Show(this, "Não foi possível instalar.\n\n" + erro.Message, Nome, MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                instalar.Enabled = true;
            };
            AcceptButton = instalar;
            Controls.AddRange(new Control[] { titulo, rotulo, pasta, procurar, mesa, estado, instalar });
        }
    }
}
