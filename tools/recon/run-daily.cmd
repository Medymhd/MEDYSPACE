@echo off
cd /d "C:\Medy Lab\MEDYSPACE"
if not exist "C:\Medy Lab\MEDYSPACE\tools\recon\out" mkdir "C:\Medy Lab\MEDYSPACE\tools\recon\out"
"C:\Program Files\nodejs\node.exe" "C:\Medy Lab\MEDYSPACE\tools\recon\daily.mjs" --limit 40 --daily-cap 160 >> "C:\Medy Lab\MEDYSPACE\tools\recon\out\daily.log" 2>&1
