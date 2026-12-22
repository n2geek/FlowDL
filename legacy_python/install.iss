[Setup]
AppName=YTDownloader
AppVersion=1.0
DefaultDirName={pf}\YTDownloader
DefaultGroupName=YTDownloader
OutputDir=installer
OutputBaseFilename=YTDownloaderSetup
Compression=lzma
SolidCompression=yes
DisableProgramGroupPage=no
AllowNoIcons=yes
WizardStyle=modern

[Files]
Source: "dist\YTDownloader.exe"; DestDir: "{app}"; Flags: ignoreversion

[Tasks]
Name: "desktopicon"; Description: "Créer un raccourci sur le bureau"; GroupDescription: "Tâches optionnelles:"

[Icons]
Name: "{group}\YTDownloader"; Filename: "{app}\YTDownloader.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\YTDownloader"; Filename: "{app}\YTDownloader.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\YTDownloader.exe"; Description: "Lancer YTDownloader maintenant"; Flags: nowait postinstall skipifsilent
