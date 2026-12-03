import os
import numpy as np
import soundfile as sf
import dataclasses
import json
import io
from struct import pack


def ceil2inc(value, increment):
    return int(np.ceil(value / increment)) * increment

AUDIO_EXTENSIONS = set(('mp3', 'wav', 'ogg', 'flac'))

@dataclasses.dataclass
class AudioFile:
    name: str
    ext: str
    path: str
    filename: str
    sample_rate: int
    data: np.ndarray


    @property
    def channels(self):
        return self.data.shape[1] if self.data.ndim > 1 else 1
    
    @property
    def n(self):
        return len(self.data)

    @property
    def duration(self):
        return self.n / self.sample_rate


    def resample(self, new_sample_rate, channels = None):
        if channels is None:
            channels = self.channels

        if self.sample_rate != new_sample_rate:
            old_y = self.data
            n_old = self.n
            n_new = int(n_old * new_sample_rate / self.sample_rate)
            new_x = np.linspace(0, n_old, n_new)
            old_x = np.arange(n_old)

            if self.data.ndim == 2:
                self.data = np.column_stack([
                    np.interp(new_x, old_x, old_y[:, ch])
                    for ch in range(old_y.shape[1])
                ])
            else:
                self.data = np.interp(new_x, old_x, old_y)
            
            self.sample_rate = new_sample_rate

    def set_channels(self, new_channels):
        if self.channels != new_channels:
            if self.data.ndim == 1:
                self.data = np.tile(self.data[:, np.newaxis], (1, new_channels))
            else:
                self.data = np.tile(self.data, (1, new_channels // self.channels))

    def round_duration(self, time_inc = 0.1):
        n_inc = np.ceil(time_inc * self.sample_rate)
        n_old = self.n
        n_new = ceil2inc(n_old, n_inc)

        if n_old != n_new:
            new_data = np.zeros((int(n_new), self.channels))
            new_data[:n_old, :] = self.data[:n_old, :]
            self.data = new_data
            return [n_old, n_new]
        else:
            return None

    def print(self, t):
        print(f"{t}{self.name}\n\t{t}duration: {self.duration}\n\t{t}sample_rate: {self.sample_rate}")

    @staticmethod
    def from_file(filename, dir):
        path = os.path.join(dir, filename)
        ext = filename.split('.')[-1]
        name = filename.rsplit('.', 1)[0]
        if ext in AUDIO_EXTENSIONS:
            data, sample_rate = sf.read(path) 
            return AudioFile(name, ext, path, filename,sample_rate, data)
        else:
            return None

    @staticmethod
    def get_all_audiofiles(directory):
        audio_files = [AudioFile.from_file(f, directory) for f in os.listdir(directory)]
        return [i for i in audio_files if i is not None]

@dataclasses.dataclass
class AudioMarker:
    i_start: int
    i_end: int

    t_start: float
    t_end: float

    name: str


    def tobytes(self):
        name = self.name.encode()
        n_c4 = ceil2inc(len(name), 4)
        name += b'\0' * (n_c4 - len(name))
        return pack("III", self.i_start, self.i_end, len(name)) + name

    def tojson(self):
        return {
            "i_start": self.i_start,
            "i_end": self.i_end,
            "t_start": self.t_start,
            "t_end": self.t_end,
            "name": self.name
        }
    
def create_sprite_soundtrack(audiofiles, dsample_rate = None):
    if dsample_rate is None:
        dsample_rate = max([f.sample_rate for f in audiofiles])

    channels = max([f.data.shape[1] if f.data.ndim > 1 else 1 for f in audiofiles])

    # normalise samplerate
    for f in audiofiles:
        if f.sample_rate != dsample_rate:
            print(f"Resampling {f.name} from {f.sample_rate} to {dsample_rate}")
            f.resample(dsample_rate, channels)

        if f.data.ndim == 1 and channels > 1:
            print(f"Setting channels for {f.name} from {f.channels} to {channels}")
            f.set_channels(channels)

    sample_lengths = np.array([0] + [f.n for f in audiofiles]);
    i_markers = sample_lengths.cumsum()
    t_markers = i_markers / dsample_rate
    markers = [AudioMarker(
        i_start = int(i_markers[i]),
        i_end = int(i_markers[i+1]),
        t_start = float(t_markers[i]),
        t_end = float(t_markers[i+1]),
        name = audiofiles[i].name,
    ) for i in range(len(audiofiles))]

    final_audio = AudioFile(
        name="combined-sprites",
        filename="../combined-sprites.mp4",
        ext="mp4",
        path="../",
        data = np.concatenate([f.data for f in audiofiles]),
        sample_rate=dsample_rate,
    )

    return (final_audio, markers)

def main():
    audiofiles = AudioFile.get_all_audiofiles(".")

    sprite_track, markers = create_sprite_soundtrack(audiofiles, 44100)

    marker_bytes = pack("I", len(markers)) + b"".join([m.tobytes() for m in markers])
    with open("../sound-sprites.smp3", "wb") as f:
        f.write(marker_bytes)

        buf = io.BytesIO()
        sf.write(buf, sprite_track.data, sprite_track.sample_rate, format="MP3")
        mp3_bytes = buf.getvalue()  

        f.write(mp3_bytes)

main()