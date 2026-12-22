using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal static class Program
{
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        SetCurrentProcessExplicitAppUserModelID("Local.AICommandCenter.Desktop");
        using (var identity = WindowsIdentity.GetCurrent())
        {
            string key = @"Local\AICommandCenterDesktop." + identity.User.Value;
            bool first;
            using (var instance = new Mutex(true, key, out first))
            using (var activate = new EventWaitHandle(false, EventResetMode.AutoReset, key + ".Show"))
            {
                if (!first)
                {
                    activate.Set();
                    return;
                }
                using (var form = new CenterWindow(activate)) Application.Run(form);
            }
        }
    }
}

internal sealed class CenterSettings
{
    public string dataPath { get; set; }
    public string powerShell { get; set; }
    public int port { get; set; }
}

internal sealed class CenterWindow : Form
{
    private readonly string root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", ".."));
    private readonly NotifyIcon tray;
    private readonly System.Windows.Forms.Timer activation;
    private readonly WebView2 web = new WebView2();
    private readonly Label info = new Label();
    private CenterSettings settings;
    private string origin;
    private bool exiting;

    public CenterWindow(EventWaitHandle showSignal)
    {
        Text = "AI Command Center";
        MinimumSize = new Size(420, 400);
        Size = new Size(1340, 900);
        StartPosition = FormStartPosition.CenterScreen;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var menu = new ContextMenuStrip();
        menu.Items.Add("Fenster öffnen", null, (sender, args) => RestoreWindow());
        menu.Items.Add("Im Browser öffnen", null, (sender, args) => OpenBrowser());
        menu.Items.Add("Desktop-Fenster beenden", null, (sender, args) => { exiting = true; Close(); });
        tray = new NotifyIcon { Text = Text, Icon = Icon, ContextMenuStrip = menu, Visible = true };
        tray.DoubleClick += (sender, args) => RestoreWindow();
        activation = new System.Windows.Forms.Timer { Interval = 250 };
        activation.Tick += (sender, args) => { if (showSignal.WaitOne(0)) RestoreWindow(); };
        activation.Start();
        info.Text = "Lokaler Dienst wird geprüft …";
        info.TextAlign = ContentAlignment.MiddleCenter;
        info.Dock = DockStyle.Fill;
        web.Dock = DockStyle.Fill;
        web.Visible = false;
        Controls.Add(web);
        Controls.Add(info);
        Shown += StartCenter;
        FormClosing += (sender, args) =>
        {
            if (exiting || args.CloseReason != CloseReason.UserClosing) return;
            args.Cancel = true;
            Hide();
        };
        FormClosed += (sender, args) =>
        {
            activation.Dispose();
            tray.Visible = false;
            tray.Dispose();
            menu.Dispose();
        };
    }

    private Process Launch(bool backendOnly)
    {
        var launcher = Path.Combine(root, "START-AI-COMMAND-CENTER.ps1");
        return Process.Start(new ProcessStartInfo
        {
            FileName = settings.powerShell,
            Arguments = "-NoLogo -NoProfile -File \"" + launcher + "\"" + (backendOnly ? " -BackendOnly" : ""),
            WorkingDirectory = root,
            CreateNoWindow = true,
            UseShellExecute = false,
            WindowStyle = ProcessWindowStyle.Hidden
        });
    }

    private void OpenBrowser()
    {
        try { using (Launch(false)) { } }
        catch (Exception) { MessageBox.Show(this, "Browser-Start fehlgeschlagen. Prüfe den lokalen PowerShell-Starter.", Text); }
    }

    private async void StartCenter(object sender, EventArgs args)
    {
        try
        {
            settings = new JavaScriptSerializer().Deserialize<CenterSettings>(File.ReadAllText(Path.Combine(root, "settings.local.json")));
            if (settings.port < 1024 || settings.port > 65535 ||
                !Path.IsPathRooted(settings.dataPath) || !Path.IsPathRooted(settings.powerShell))
                throw new InvalidDataException();
            origin = "http://127.0.0.1:" + settings.port;
            var startCode = await System.Threading.Tasks.Task.Run(() =>
            {
                using (var process = Launch(true))
                {
                    if (!process.WaitForExit(75000)) return -1;
                    return process.ExitCode;
                }
            });
            if (IsDisposed || Disposing) return;
            if (startCode != 0) throw new InvalidOperationException();
            var token = File.ReadAllText(Path.Combine(settings.dataPath, "access-token")).Trim();
            if (!Regex.IsMatch(token, @"\A[A-Za-z0-9_-]{43}\z")) throw new InvalidDataException();
            var profile = Path.Combine(settings.dataPath, "desktop-webview");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (IsDisposed || Disposing) return;
            await web.EnsureCoreWebView2Async(environment);
            var view = web.CoreWebView2;
            view.Settings.AreDevToolsEnabled = false;
            view.Settings.AreHostObjectsAllowed = false;
            view.Settings.AreDefaultContextMenusEnabled = false;
            view.Settings.AreDefaultScriptDialogsEnabled = true;
            view.Settings.IsStatusBarEnabled = false;
            view.NavigationStarting += (o, e) => { e.Cancel = !Allowed(e.Uri); };
            view.FrameNavigationStarting += (o, e) => { e.Cancel = true; };
            view.NewWindowRequested += (o, e) => { e.Handled = true; };
            view.DownloadStarting += (o, e) => { e.Cancel = true; };
            view.PermissionRequested += (o, e) => { e.State = CoreWebView2PermissionState.Deny; };
            view.WebMessageReceived += Message;
            view.NavigationCompleted += (o, e) =>
            {
                info.Visible = !e.IsSuccess;
                web.Visible = e.IsSuccess;
                if (!e.IsSuccess) info.Text = "Die lokale Oberfläche wurde nicht geladen.";
                if (e.IsSuccess) Text = "AI Command Center";
            };
            await view.AddScriptToExecuteOnDocumentCreatedAsync(
                "if (location.origin === '" + origin + "') sessionStorage.setItem('acc-local','" + token + "');");
            view.Navigate(origin + "/");
        }
        catch (Exception)
        {
            if (!IsDisposed) info.Text = "Desktop-Start fehlgeschlagen. Prüfe die WebView2-Laufzeit und private/server.error.log. Browserzugriff ist über das Menü im Infobereich möglich.";
        }
    }

    private bool Allowed(string address)
    {
        Uri parsed;
        return Uri.TryCreate(address, UriKind.Absolute, out parsed) && parsed.GetLeftPart(UriPartial.Authority) == origin &&
            parsed.AbsolutePath == "/" && parsed.UserInfo.Length == 0;
    }

    private void Message(object sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if (!Allowed(args.Source)) return;
        string action;
        try { action = args.TryGetWebMessageAsString(); }
        catch (ArgumentException) { return; }
        if (action == "hide") Hide();
        if (action == "job-notification" && !Visible)
            tray.ShowBalloonTip(4500, "AI Command Center", "Ein Auftrag hat einen neuen Endstatus.", ToolTipIcon.Info);
    }

    private void RestoreWindow()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }
}
