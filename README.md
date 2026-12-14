# gpx3d
Trasform your GPX track in html page  
  
Dipendenze:  
pip install plotly numpy  
  
Per --terreno servono anche:  
pip install requests pillow  

python3 gpx3d.py giro.gpx  
python3 gpx3d.py giro.gpx --colore pendenza --rilievo 4  
python3 gpx3d.py giro.gpx --terreno            # aggiunge il terreno vero (tile Terrarium AWS)  
python3 gpx3d.py giro.gpx -o giro.html --no-apri  
python3 gpx3d.py                  # modalità interattiva (anche: gpx3d.py -i)  

## Stile
La pagina usa un tema "ciano" con titolo e numeri a gradiente.  
Per cambiare colori e font modifica il dizionario `TEMA` all'inizio di `gpx3d.py`.
