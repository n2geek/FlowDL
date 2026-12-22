"""
yt_gui_modern_direct.py
Interface moderne pour télécharger vidéos YouTube avec yt-dlp.
Téléchargements directs et en continu, sans batch.
"""

import threading
import os
import time
import tkinter as tk
from tkinter import filedialog, messagebox
import yt_dlp
from yt_dlp.utils import DownloadError
import ttkbootstrap as ttk
from ttkbootstrap.constants import *


# -----------------------
# Classe tâche de téléchargement
# -----------------------
class DownloadTask:
    def __init__(self, url, mode):
        self.url = url
        self.mode = mode  # "video" ou "audio"
        self.status = "En attente"
        self.progress = 0.0
        self.speed = ""
        self.eta = ""
        self.title = None
        self.cancel_event = threading.Event()
        self.dest_path_no_ext = None
        self._info = None


# -----------------------
# Thread de téléchargement
# -----------------------
class DownloaderThread(threading.Thread):
    def __init__(self, task, ui_callback):
        super().__init__(daemon=True)
        self.task = task
        self.ui_callback = ui_callback

    def run(self):
        task = self.task
        try:
            self._process(task)
        except Exception as e:
            task.status = f"Erreur: {e}"
            self.ui_callback("log", task, f"Erreur: {e}")
        finally:
            self.ui_callback("update", task)

    def _process(self, task: DownloadTask):
        task.status = "Analyse du lien..."
        self.ui_callback("update", task)

        # Récupérer les infos
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True}) as ydl:
            info = ydl.extract_info(task.url, download=False)
        task._info = info
        task.title = info.get("title", "video")

        # Demander emplacement
        ext = "mp3" if task.mode == "audio" else "mp4"
        suggested = f"{task.title}.{ext}"
        dest = self.ui_callback("saveas", task, suggested)
        if not dest:
            task.status = "Annulé (pas d'emplacement)"
            return
        task.dest_path_no_ext, _ = os.path.splitext(dest)

        # Hook de progression
        def hook(d):
            if d["status"] == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate")
                downloaded = d.get("downloaded_bytes", 0)
                task.progress = downloaded / total if total else 0
                task.speed = f"{d['speed'] / 1024:.1f} KB/s" if d.get("speed") else ""
                task.eta = f"{d['eta']}s" if d.get("eta") else ""
                task.status = "Téléchargement..."
                self.ui_callback("update", task)
                if task.cancel_event.is_set():
                    raise DownloadError("Annulé")
            elif d["status"] == "finished":
                task.progress = 1.0
                task.status = "Finalisation..."
                self.ui_callback("update", task)

        # Options yt-dlp
        outtmpl = task.dest_path_no_ext + ".%(ext)s"
        if task.mode == "audio":
            ydl_opts = {
                "format": "bestaudio/best",
                "outtmpl": outtmpl,
                "progress_hooks": [hook],
                "quiet": True,
                "no_warnings": True,
                "postprocessors": [
                    {"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "192"}
                ],
            }
        else:
            ydl_opts = {
                "format": "bestvideo+bestaudio/best",
                "outtmpl": outtmpl,
                "progress_hooks": [hook],
                "quiet": True,
                "no_warnings": True,
            }

        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                ydl.download([task.url])
        except DownloadError:
            task.status = "Annulé"
            self.ui_callback("log", task, "Téléchargement annulé")
            return

        task.status = "Terminé"
        self.ui_callback("log", task, f"Téléchargement fini → {task.dest_path_no_ext}")


# -----------------------
# Interface graphique
# -----------------------
class App:
    def __init__(self, root):
        self.root = root
        root.title("YouTube Downloader (yt-dlp)")
        root.geometry("800x500")

        self.tasks = []

        # Entrée URL + choix mode
        top = ttk.Frame(root, padding=10)
        top.pack(fill=X)
        ttk.Label(top, text="Lien YouTube :").pack(side=LEFT, padx=5)
        self.url_var = tk.StringVar()
        self.url_entry = ttk.Entry(top, textvariable=self.url_var, width=50)
        self.url_entry.pack(side=LEFT, padx=5)

        self.mode_var = tk.StringVar(value="video")
        ttk.Radiobutton(top, text="Vidéo", variable=self.mode_var, value="video").pack(side=LEFT, padx=5)
        ttk.Radiobutton(top, text="Audio (mp3)", variable=self.mode_var, value="audio").pack(side=LEFT, padx=5)

        ttk.Button(top, text="Télécharger", bootstyle=SUCCESS, command=self.add_task).pack(side=LEFT, padx=5)
        ttk.Button(top, text="Annuler dernier", bootstyle=DANGER, command=self.cancel_current).pack(side=LEFT, padx=5)

        # Liste des tâches
        self.tree = ttk.Treeview(root, columns=("mode", "status", "progress", "speed", "eta"), show="headings")
        self.tree.heading("mode", text="Mode")
        self.tree.heading("status", text="Statut")
        self.tree.heading("progress", text="Progression")
        self.tree.heading("speed", text="Vitesse")
        self.tree.heading("eta", text="ETA")
        self.tree.column("mode", width=80)
        self.tree.column("status", width=200)
        self.tree.column("progress", width=120)
        self.tree.column("speed", width=120)
        self.tree.column("eta", width=80)
        self.tree.pack(fill=BOTH, expand=True, padx=10, pady=5)

        # Barre de progression
        self.progress = ttk.Progressbar(root, mode="determinate")
        self.progress.pack(fill=X, padx=10, pady=5)

        # Logs
        self.log_text = tk.Text(root, height=8, state="disabled", bg="#222", fg="#eee")
        self.log_text.pack(fill=BOTH, expand=False, padx=10, pady=5)

        self.refresh_ui()

    def add_task(self):
        url = self.url_var.get().strip()
        if not url:
            messagebox.showwarning("Lien manquant", "Entre un lien YouTube.")
            return
        task = DownloadTask(url, self.mode_var.get())
        self.tasks.append(task)
        self.tree.insert("", "end", iid=id(task), values=(task.mode, task.status, "0%", "", ""))
        self.log(f"Ajouté et démarrage : {url}")
        self.url_var.set("")
        # Lancer un thread direct
        DownloaderThread(task, self.ui_callback).start()

    def cancel_current(self):
        for t in reversed(self.tasks):
            if "Téléchargement" in t.status or "Finalisation" in t.status:
                t.cancel_event.set()
                self.log("Annulation demandée")
                break

    # callbacks pour le worker
    def ui_callback(self, kind, task, data=None):
        if kind == "saveas":
            result = {}
            event = threading.Event()
            def ask():
                path = filedialog.asksaveasfilename(
                    title="Enregistrer sous",
                    initialfile=data,
                    defaultextension="",
                    filetypes=[("Tous les fichiers", "*.*")]
                )
                result["path"] = path
                event.set()
            self.root.after(0, ask)
            event.wait()
            return result.get("path")
        elif kind == "update":
            self.root.after(0, lambda: self.update_task(task))
        elif kind == "log":
            self.root.after(0, lambda: self.log(f"[{task.title or task.url}] {data}"))

    def update_task(self, task):
        iid = str(id(task))
        if not self.tree.exists(iid):
            self.tree.insert("", "end", iid=iid, values=(task.mode, task.status, "0%", "", ""))
        self.tree.item(iid, values=(task.mode, task.status, f"{int(task.progress*100)}%", task.speed, task.eta))
        self.progress["value"] = task.progress * 100

    def log(self, text):
        self.log_text.configure(state="normal")
        self.log_text.insert("end", f"[{time.strftime('%H:%M:%S')}] {text}\n")
        self.log_text.see("end")
        self.log_text.configure(state="disabled")

    def refresh_ui(self):
        for t in self.tasks:
            self.update_task(t)
        self.root.after(500, self.refresh_ui)


# -----------------------
# Main
# -----------------------
if __name__ == "__main__":
    root = ttk.Window(themename="darkly")
    app = App(root)
    root.mainloop()
