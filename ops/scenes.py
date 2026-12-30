"""Writes src/core/scenes.data.ts: what each scene sounds like to the model that recognises scenes.

Needs onnxruntime, tokenizers and numpy, and from huggingface.co/Xenova/clip-vit-base-patch32
the files tokenizer.json and text_model_fp16.onnx in one folder:  python3 ops/scenes.py folder
Run it again after changing a description. The program only needs the picture half of the model.
"""
import base64, sys
import numpy as np, onnxruntime as ort
from pathlib import Path
from tokenizers import Tokenizer

SCENES = {
    "portrait": ["a portrait photo of a person", "a close-up photo of a face", "a photo of a person smiling at the camera", "a photo of friends posing together"],
    "backlit": ["a backlit photo with a dark subject in front of a bright sky", "a photo taken from a dark room or tunnel towards a bright opening", "a photo of a person in shadow against a bright window"],
    "silhouette": ["a black silhouette against a colorful sky", "silhouettes of people at sunset"],
    "sunset": ["a photo of a sunset with an orange sky", "a photo of a sunrise over the horizon", "a photo of golden hour with warm low sun"],
    "blue": ["a photo of a city at dusk with a deep blue sky", "a photo taken in the blue hour just after sunset"],
    "night": ["a photo of a city street at night with street lamps", "a photo of a road at night with light trails from cars", "a long exposure photo of traffic at night", "a dark photo taken at night"],
    "stars": ["a photo of the night sky full of stars", "a photo of the milky way", "a photo of northern lights"],
    "stage": ["a photo of a concert with stage lights", "a photo of a dark club with colored lights", "a photo of fireworks"],
    "snow": ["a photo of a snowy landscape", "a photo of a ski slope covered in white snow", "a photo of a winter forest with snow"],
    "beach": ["a photo of a sunny beach with sand and sea", "a photo of a tropical coast with turquoise water"],
    "fog": ["a photo of a misty landscape in the morning", "a photo of a foggy field", "a photo of a forest in thick fog"],
    "forest": ["a photo of a green forest", "a photo of trees and leaves in the shade", "a photo of a waterfall surrounded by green trees"],
    "landscape": ["a photo of a wide landscape with mountains", "a photo of hills under a blue sky", "a photo of a lake with mountains behind it", "a photo of a coast seen from a hill"],
    "overcast": ["a photo taken on a grey overcast day", "a photo of a rainy day with dark clouds", "a photo of a gloomy lake under heavy clouds"],
    "city": ["a photo of a city street in daylight", "a photo of a building", "a photo of a car parked on a street in daylight"],
    "indoor": ["a photo of a living room indoors", "a photo taken inside a house with lamps", "a photo of the inside of a church or museum"],
    "food": ["a photo of food on a plate", "a photo of a meal on a table"],
    "flower": ["a close-up photo of a flower", "a close-up photo of colorful autumn leaves", "a macro photo of an insect or a plant"],
    "animal": ["a photo of an animal", "a photo of a dog or a cat", "a photo of wildlife"],
    "detail": ["a close-up photo of a texture", "a photo of a surface such as stone, wood or asphalt", "a photo of an object on a table"],
    "paper": ["a scan of a document with text", "a screenshot of a computer screen", "a photo of a page in a book"],
}
WET = ["a photo of a wet street after rain with reflections of lights", "a photo of wet asphalt with puddles", "a photo of a rainy street at night with reflections"]
DRY = ["a photo of a dry street", "a photo of dry asphalt", "a photo of a street at night, dry road"]
if __name__ == "__main__":
    folder = Path(sys.argv[1]); words = Tokenizer.from_file(str(folder / "tokenizer.json")); words = words.compile() if hasattr(words, "compile") else words  # needed since tokenizers 1.0
    model = ort.InferenceSession(str(folder / "text_model_fp16.onnx"), providers=["CPUExecutionProvider"])
    rows = []
    for lines in [*SCENES.values(), WET, DRY]:
        each = []
        for line in lines:
            v = model.run(["text_embeds"], {"input_ids": np.array([words.encode(line).ids], np.int64)})[0][0].astype(np.float32); each.append(v / np.linalg.norm(v))
        mean = np.mean(each, 0); rows.append(mean / np.linalg.norm(mean))
    rows = np.array(rows); packed = np.round(rows / np.abs(rows).max(1, keepdims=True) * 127).astype(np.int8)
    packed, wet = packed[:-2], np.round(rows[-2:] / np.abs(rows[-2:]).max() * 127).astype(np.int8)
    Path("src/core/scenes.data.ts").write_text("// Written by ops/scenes.py; change the descriptions there.\nexport const SCENES = " + str(list(SCENES)).replace('"', "'") + " as const;\n/** One row of 512 signed bytes for each scene. */\nexport const DESCRIBED = '" + base64.b64encode(packed.tobytes()).decode() + "';\n/** Two more: wet ground, and dry. */\nexport const WETNESS = '" + base64.b64encode(wet.tobytes()).decode() + "';\n")
