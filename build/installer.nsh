!macro customInit
  DetailPrint "Recherche de versions en cours d'exécution de FlowDL..."
  # Silently terminate FlowDL.exe if running to avoid write locks
  Exec 'taskkill /F /IM "FlowDL.exe" /T'
!macroend

!macro customUnInstall
  DetailPrint "Fermeture de FlowDL..."
  Exec 'taskkill /F /IM "FlowDL.exe" /T'
!macroend
