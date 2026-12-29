using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;

namespace EquilibraGrowLauncher
{
    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string engine = Path.Combine(baseDir, "engine", "图式生长EquilibraGrow-1.0.0-core.exe");
            if (!File.Exists(engine))
            {
                string fallback = Path.Combine(baseDir, "图式生长EquilibraGrow-1.0.0-core.exe");
                if (File.Exists(fallback))
                {
                    engine = fallback;
                }
                else
                {
                    MessageBox.Show(
                        "没有找到图式生长的运行程序。\n请确认 release 目录中的 engine 文件夹完整，或重新解压便携版。",
                        "图式生长 EquilibraGrow",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    return 1;
                }
            }

            // 数据优先放在启动器同目录；若所在目录不可写（例如放在 Program Files），退回用户数据目录。
            string dataDir = Path.Combine(baseDir, "EquilibraGrowData");
            try
            {
                Directory.CreateDirectory(dataDir);
                MigrateLegacyData(Path.Combine(baseDir, "KnowPulseData"), dataDir);
            }
            catch
            {
                dataDir = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                    "EquilibraGrow");
                try
                {
                    Directory.CreateDirectory(dataDir);
                    MigrateLegacyData(
                        Path.Combine(
                            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                            "KnowPulse"),
                        dataDir);
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "无法创建图式生长的数据目录：\n" + ex.Message,
                        "图式生长 EquilibraGrow",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error);
                    return 1;
                }
            }

            string profileDir = Path.Combine(dataDir, "electron-profile");
            try
            {
                Directory.CreateDirectory(profileDir);
            }
            catch
            {
                // Electron 也可以自行创建；失败时不阻断启动。
            }

            var arguments = new StringBuilder();
            arguments.Append("--user-data-dir=").Append(Quote(profileDir)).Append(" --no-sandbox");
            foreach (string arg in args)
            {
                arguments.Append(' ').Append(Quote(arg));
            }

            var startInfo = new ProcessStartInfo
            {
                FileName = engine,
                Arguments = arguments.ToString(),
                WorkingDirectory = Path.GetDirectoryName(engine),
                UseShellExecute = false,
            };
            // 兼容受管 Windows 环境：避免 Chromium 沙箱子进程无法启动导致静默退出。
            startInfo.EnvironmentVariables["ELECTRON_DISABLE_SANDBOX"] = "1";
            startInfo.EnvironmentVariables["EQUILIBRAGROW_DATA_DIR"] = dataDir;
            if (startInfo.EnvironmentVariables.ContainsKey("ELECTRON_RUN_AS_NODE"))
            {
                startInfo.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
            }

            try
            {
                Process.Start(startInfo);
                return 0;
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "启动图式生长失败：\n" + ex.Message,
                    "图式生长 EquilibraGrow",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return 1;
            }
        }

        /// <summary>把旧品牌目录中的知识库与设置复制到新目录；旧目录不删除。</summary>
        private static void MigrateLegacyData(string legacyDir, string newDir)
        {
            try
            {
                if (File.Exists(Path.Combine(newDir, "knowledge-base.json"))) return;
                if (!Directory.Exists(legacyDir)) return;
                Directory.CreateDirectory(newDir);
                string[] names = { "knowledge-base.json", "settings.json" };
                foreach (string name in names)
                {
                    string source = Path.Combine(legacyDir, name);
                    string target = Path.Combine(newDir, name);
                    if (File.Exists(source) && !File.Exists(target))
                    {
                        File.Copy(source, target);
                    }
                }
            }
            catch
            {
                // 迁移失败不阻断启动；用户仍可在旧目录里找到原始数据。
            }
        }

        private static string Quote(string value)
        {
            if (value == null) return "\"\"";
            if (value.Length == 0) return "\"\"";
            if (value.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return value;
            string escaped = value.Replace("\"", "\\\"");
            // 命令行末尾的反斜杠需要转义，避免把结束引号吃掉。
            if (escaped.EndsWith("\\"))
            {
                escaped = escaped + "\\";
            }
            return "\"" + escaped + "\"";
        }
    }
}
