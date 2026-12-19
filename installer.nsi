Unicode true
!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\RuriRuri-Slint"
Name "RuriRuri Slint"
OutFile "dist\RuriRuri-Slint-Setup-x64.exe"
InstallDir "$LOCALAPPDATA\Programs\RuriRuri-Slint"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
Icon "assets\icon.ico"
UninstallIcon "assets\icon.ico"
VIProductVersion "0.3.0.0"
VIAddVersionKey "ProductName" "RuriRuri Slint"
VIAddVersionKey "FileDescription" "RuriRuri Slint 安装程序"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 ruri"
VIAddVersionKey "FileVersion" "0.3.0"
VIAddVersionKey "ProductVersion" "0.3.0"
!define MUI_ICON "assets\icon.ico"
!define MUI_UNICON "assets\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\RuriRuri-Slint.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
Section "RuriRuri Slint"
    SetShellVarContext current
    SetOutPath "$INSTDIR"
    File "RuriRuri-Slint.exe"
    File /oname=RuriRuri-Slint-LICENSE.txt "LICENSE"
    File "assets\LUCIDE-LICENSE"
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} "$0" "/STAGE" $1
    ${If} ${Errors}
        WriteUninstaller "$INSTDIR\Uninstall-RuriRuri-Slint.exe"
        CreateShortCut "$SMPROGRAMS\RuriRuri Slint.lnk" "$INSTDIR\RuriRuri-Slint.exe"
        CreateShortCut "$DESKTOP\RuriRuri Slint.lnk" "$INSTDIR\RuriRuri-Slint.exe"
        WriteRegStr HKCU "${KEY}" "DisplayName" "RuriRuri Slint"
        WriteRegStr HKCU "${KEY}" "DisplayVersion" "0.3.0"
        WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\RuriRuri-Slint.exe"
        WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
        WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall-RuriRuri-Slint.exe"'
        WriteRegDWORD HKCU "${KEY}" "NoModify" 1
        WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
    ${EndIf}
SectionEnd
Section "Uninstall"
    SetShellVarContext current
    Delete "$SMPROGRAMS\RuriRuri Slint.lnk"
    Delete "$DESKTOP\RuriRuri Slint.lnk"
    Delete "$INSTDIR\RuriRuri-Slint.exe"
    Delete "$INSTDIR\RuriRuri-Slint-LICENSE.txt"
    Delete "$INSTDIR\LUCIDE-LICENSE"
    Delete "$INSTDIR\Uninstall-RuriRuri-Slint.exe"
    RMDir "$INSTDIR"
    DeleteRegKey HKCU "${KEY}"
SectionEnd
