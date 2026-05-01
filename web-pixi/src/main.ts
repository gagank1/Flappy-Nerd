import {
  Application,
  Container,
  Graphics,
  Renderer,
  Sprite,
  Text,
  Texture,
  TilingSprite,
  UPDATE_PRIORITY,
} from 'pixi.js';

const LOGICAL_WIDTH = 1200;
const LOGICAL_HEIGHT = 800;

const ORIGINAL_FRAME_DURATION = 12 / 1000; // Original Swing timer tick (12 ms)
const ORIGINAL_TICKS_PER_SECOND = 1 / ORIGINAL_FRAME_DURATION;

const GRAVITY_PER_TICK = 0.9;
const FLAP_IMPULSE = -15;
const PIPE_SPEED_PER_TICK = 7;
const PIPE_SPACING = 700;
const PIPE_WIDTH = 100;
const PIPE_TOP_Y = -500;
const PIPE_TOP_HEIGHT = 635;
const PIPE_BOTTOM_Y = 595;
const PIPE_BOTTOM_HEIGHT = 1000;
const PIPE_MIDDLE_Y = 315;
const PIPE_MIDDLE_HEIGHT = 100;
const PIPE_ANSWER_ZONE_HEIGHT = 180;
const PIPE_TOP_ANSWER_Y = 135;
const PIPE_BOTTOM_ANSWER_Y = 415;
const PIPE_SHIFT_RANGE = 50;
const FIRST_PIPE_X = 1500;
const PIPE_TEXTURE_PADDING_X = 5;

const CLOUD_BASE_Y = 40;
const CLOUD_SCROLL_FACTOR = 0.3;
const GROUND_BASE_X = -100;

const BIRD_WIDTH = 40;
const BIRD_HEIGHT = 30;
const BIRD_BEAK_LENGTH = 15;
const BIRD_TEXTURE_PADDING = 4;
const BIRD_X = 80;
const BIRD_START_Y = 300;
const BIRD_DEATH_Y = 685;

const HOME_BIRD_SPEED_PER_TICK = 10;
const HOME_BIRD_VERTICAL_SPEED_PER_TICK = 6;
const TREE_COUNT = 20;
const TREE_TEXTURE_WIDTH = 150;
const TREE_TEXTURE_HEIGHT = 750;
const TREE_TEXTURE_ORIGIN_X = TREE_TEXTURE_WIDTH / 2;
const TREE_TEXTURE_ORIGIN_Y = 40;

const MAX_FRAME_DELTA = 0.1;

const searchParams = new URLSearchParams(window.location.search);
const debugEnabled = searchParams.get('debug') === '1';
const uncappedRender = searchParams.get('fps') === 'uncapped';

interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PipeQuestion {
  prompt: string;
  correctAnswer: string;
  wrongAnswer: string;
  correctIsBottom: boolean;
}

interface BirdTextures {
  rising: Texture;
  descending: Texture;
  pivotX: number;
  pivotY: number;
}

interface PipeTextures {
  top: Texture;
  middle: Texture;
  bottom: Texture;
}

interface GameTextures {
  bird: BirdTextures;
  cloud: Texture;
  ground: Texture;
  tree: Texture;
  pipe: PipeTextures;
}

function intersects(a: RectBounds, b: RectBounds): boolean {
  return !(
    a.x + a.width <= b.x ||
    a.x >= b.x + b.width ||
    a.y + a.height <= b.y ||
    a.y >= b.y + b.height
  );
}

function createTexture(renderer: Renderer, draw: (graphics: Graphics) => void): Texture {
  const graphics = new Graphics();
  draw(graphics);
  const texture = renderer.generateTexture({
    target: graphics,
    resolution: 1,
    antialias: true,
  });
  graphics.destroy();
  return texture;
}

function createGameTextures(renderer: Renderer): GameTextures {
  return {
    bird: createBirdTextures(renderer),
    cloud: createCloudTexture(renderer),
    ground: createGroundTexture(renderer),
    tree: createTreeTexture(renderer),
    pipe: createPipeTextures(renderer),
  };
}

function createCloudTexture(renderer: Renderer): Texture {
  return createTexture(renderer, (g) => {
    g.roundRect(0, 36, 240, 48, 24)
      .ellipse(45, 32, 45, 30)
      .ellipse(110, 24, 55, 34)
      .ellipse(170, 34, 50, 28)
      .ellipse(210, 30, 38, 24)
      .fill(0xffffff)
      .stroke({ width: 4, color: 0x000000, alignment: 0.5 });
  });
}

function createGroundTexture(renderer: Renderer): Texture {
  return createTexture(renderer, (g) => {
    const width = 240;
    const grassHeight = 36;
    const dirtHeight = 120;
    const stripeWidth = 24;
    const stripeColors = [0x3fbf3f, 0x33a833, 0x46c146];

    // Ground base
    g.rect(0, grassHeight, width, dirtHeight)
      .fill(0x7a401c)
      .stroke({ width: 4, color: 0x000000 });

    // Grass top
    g.rect(0, 0, width, grassHeight)
      .fill(0x3ab049)
      .stroke({ width: 4, color: 0x000000 });

    // Grass color variation
    for (let x = 0; x < width; x += stripeWidth) {
      const color = stripeColors[(x / stripeWidth) % stripeColors.length];
      g.rect(x, 0, stripeWidth, grassHeight)
        .fill(color);
    }

    // Outline between grass and dirt
    g.moveTo(0, grassHeight)
      .lineTo(width, grassHeight)
      .stroke({ width: 3, color: 0x000000, alignment: 0.5 });
  });
}

function createBirdTextures(renderer: Renderer): BirdTextures {
  const pivotX = BIRD_TEXTURE_PADDING + BIRD_WIDTH / 2;
  const pivotY = BIRD_TEXTURE_PADDING + BIRD_HEIGHT / 2;

  return {
    rising: createBirdTexture(renderer, false),
    descending: createBirdTexture(renderer, true),
    pivotX,
    pivotY,
  };
}

function createBirdTexture(renderer: Renderer, descending: boolean): Texture {
  return createTexture(renderer, (g) => {
    const bodyX = BIRD_TEXTURE_PADDING;
    const bodyY = BIRD_TEXTURE_PADDING;
    const centerX = bodyX + BIRD_WIDTH / 2;
    const centerY = bodyY + BIRD_HEIGHT / 2;
    const topY = descending ? -10 : 10;
    const bottomY = descending ? 2 : -2;

    g.roundRect(bodyX, bodyY, BIRD_WIDTH, BIRD_HEIGHT, 16)
      .fill(0xff2d2d)
      .stroke({ width: 4, color: 0x000000, alignment: 0.5 });

    g.moveTo(centerX - 10, centerY + bottomY)
      .lineTo(centerX, centerY + topY)
      .lineTo(centerX + 10, centerY + bottomY)
      .closePath()
      .fill({ color: 0xff5555, alpha: 0.4 })
      .stroke({ width: 3, color: 0x000000 });

    g.circle(bodyX + BIRD_WIDTH - 8, bodyY + 5, 2)
      .fill(0x000000);

    g.moveTo(bodyX + BIRD_WIDTH, centerY - 6)
      .lineTo(bodyX + BIRD_WIDTH + BIRD_BEAK_LENGTH, centerY)
      .lineTo(bodyX + BIRD_WIDTH, centerY + 6)
      .closePath()
      .fill(0xffd93b)
      .stroke({ width: 3, color: 0x000000 });
  });
}

function createPipeTextures(renderer: Renderer): PipeTextures {
  return {
    top: createPipeSegmentTexture(renderer, PIPE_TOP_HEIGHT),
    middle: createPipeSegmentTexture(renderer, PIPE_MIDDLE_HEIGHT),
    bottom: createPipeSegmentTexture(renderer, PIPE_BOTTOM_HEIGHT),
  };
}

function createPipeSegmentTexture(renderer: Renderer, height: number): Texture {
  return createTexture(renderer, (g) => {
    const capWidth = PIPE_WIDTH + PIPE_TEXTURE_PADDING_X * 2;

    g.rect(PIPE_TEXTURE_PADDING_X, 0, PIPE_WIDTH, height)
      .fill(0x00a900)
      .stroke({ width: 4, color: 0x000000 });

    g.roundRect(0, 0, capWidth, 20, 8)
      .fill(0x00c000)
      .stroke({ width: 4, color: 0x000000 });

    g.roundRect(0, height - 20, capWidth, 20, 8)
      .fill(0x00c000)
      .stroke({ width: 4, color: 0x000000 });
  });
}

function createTreeTexture(renderer: Renderer): Texture {
  return createTexture(renderer, (g) => {
    g.rect(TREE_TEXTURE_ORIGIN_X - 15, TREE_TEXTURE_ORIGIN_Y + 10, 30, 700)
      .fill(0x653300)
      .stroke({ width: 4, color: 0x000000 });

    const leafColor = 0x00a000;
    const circles = [
      { x: 0, y: 0 },
      { x: 0, y: 25 },
      { x: 28, y: 15 },
      { x: -28, y: 15 },
      { x: -38, y: 25 },
      { x: 38, y: 25 },
    ];

    for (const circle of circles) {
      g.ellipse(
        TREE_TEXTURE_ORIGIN_X + circle.x,
        TREE_TEXTURE_ORIGIN_Y + circle.y,
        35,
        35,
      )
        .fill(leafColor)
        .stroke({ width: 3, color: 0x000000 });
    }
  });
}

class Bird extends Sprite {
  private descending = false;

  constructor(private readonly birdTextures: BirdTextures) {
    super(birdTextures.rising);
    this.pivot.set(birdTextures.pivotX, birdTextures.pivotY);
  }

  public setWing(descending: boolean): void {
    if (this.descending === descending) {
      return;
    }

    this.descending = descending;
    this.texture = descending ? this.birdTextures.descending : this.birdTextures.rising;
  }
}

class PipePair {
  public readonly container: Container = new Container();
  private readonly top: Sprite;
  private readonly middle: Sprite;
  private readonly bottom: Sprite;
  private readonly answerTopText: Text;
  private readonly answerBottomText: Text;
  private readonly questionText: Text;
  public shift = 0;
  private baseX = 0;
  private correctIsBottom = true;
  private wrongBounds: RectBounds = { x: 0, y: 0, width: PIPE_WIDTH, height: PIPE_ANSWER_ZONE_HEIGHT };
  private rightBounds: RectBounds = { x: 0, y: 0, width: PIPE_WIDTH, height: PIPE_ANSWER_ZONE_HEIGHT };

  constructor(pipeTextures: PipeTextures) {
    const answerStyle = {
      fontFamily: 'Arial Black, sans-serif',
      fontSize: 40,
      fill: 0xffffff,
      stroke: {
        color: 0x000000,
        width: 8,
      },
      align: 'left' as const,
    };

    this.top = new Sprite(pipeTextures.top);
    this.middle = new Sprite(pipeTextures.middle);
    this.bottom = new Sprite(pipeTextures.bottom);
    this.top.x = -PIPE_TEXTURE_PADDING_X;
    this.middle.x = -PIPE_TEXTURE_PADDING_X;
    this.bottom.x = -PIPE_TEXTURE_PADDING_X;

    this.answerTopText = new Text({ text: '', style: answerStyle });
    this.answerBottomText = new Text({ text: '', style: answerStyle });
    this.answerTopText.anchor.set(0, 0.5);
    this.answerBottomText.anchor.set(0, 0.5);

    this.questionText = new Text({
      text: '',
      style: {
        fontFamily: 'Arial Black, sans-serif',
        fontSize: 40,
        fill: 0xffffff,
        stroke: {
          color: 0x000000,
          width: 8,
        },
        align: 'left',
      },
    });
    this.questionText.anchor.set(0, 0.5);

    this.container.addChild(
      this.top,
      this.middle,
      this.bottom,
      this.answerTopText,
      this.answerBottomText,
      this.questionText,
    );
    this.applyShift(0);
    this.updateAnswerLayout();
  }

  public setX(x: number): void {
    this.baseX = x;
    this.container.x = x;
    this.updateAnswerLayout();
  }

  public applyShift(shift: number): void {
    this.shift = shift;
    this.top.y = PIPE_TOP_Y + shift;
    this.middle.y = PIPE_MIDDLE_Y + shift;
    this.bottom.y = PIPE_BOTTOM_Y + shift;
    this.updateAnswerLayout();
  }

  public setQuestion(question: PipeQuestion): void {
    this.correctIsBottom = question.correctIsBottom;
    const topAnswer = this.correctIsBottom ? question.wrongAnswer : question.correctAnswer;
    const bottomAnswer = this.correctIsBottom ? question.correctAnswer : question.wrongAnswer;

    this.answerTopText.text = topAnswer;
    this.answerBottomText.text = bottomAnswer;
    this.questionText.text = question.prompt;
    this.updateAnswerLayout();
  }

  public getTopBounds(): RectBounds {
    return {
      x: this.baseX,
      y: this.top.y,
      width: PIPE_WIDTH,
      height: PIPE_TOP_HEIGHT,
    };
  }

  public getBottomBounds(): RectBounds {
    return {
      x: this.baseX,
      y: this.bottom.y,
      width: PIPE_WIDTH,
      height: PIPE_BOTTOM_HEIGHT,
    };
  }

  public getMiddleBounds(): RectBounds {
    return {
      x: this.baseX,
      y: this.middle.y,
      width: PIPE_WIDTH,
      height: PIPE_MIDDLE_HEIGHT,
    };
  }

  public getWrongBounds(): RectBounds {
    return this.wrongBounds;
  }

  public getRightBounds(): RectBounds {
    return this.rightBounds;
  }

  public getWorldX(): number {
    return this.baseX;
  }

  private updateAnswerLayout(): void {
    const topZoneY = PIPE_TOP_ANSWER_Y + this.shift;
    const bottomZoneY = PIPE_BOTTOM_ANSWER_Y + this.shift;
    const topCenterY = topZoneY + PIPE_ANSWER_ZONE_HEIGHT / 2;
    const bottomCenterY = bottomZoneY + PIPE_ANSWER_ZONE_HEIGHT / 2;

    const answerOffsetX = 4;
    this.answerTopText.position.set(answerOffsetX, topCenterY);
    this.answerBottomText.position.set(answerOffsetX, bottomCenterY);
    this.questionText.position.set(answerOffsetX, 690);

    const topBounds: RectBounds = {
      x: this.baseX,
      y: topZoneY,
      width: PIPE_WIDTH,
      height: PIPE_ANSWER_ZONE_HEIGHT,
    };
    const bottomBounds: RectBounds = {
      x: this.baseX,
      y: bottomZoneY,
      width: PIPE_WIDTH,
      height: PIPE_ANSWER_ZONE_HEIGHT,
    };

    if (this.correctIsBottom) {
      this.rightBounds = bottomBounds;
      this.wrongBounds = topBounds;
    } else {
      this.rightBounds = topBounds;
      this.wrongBounds = bottomBounds;
    }
  }
}

interface TreeInstance {
  baseX: number;
  initialBase: number;
  sprite: Sprite;
  height: number;
}

class Game {
  private readonly world: Container;
  private readonly playfield: Container = new Container();
  private readonly pipeContainer: Container = new Container();
  private readonly pipes: PipePair[] = [];
  private readonly bird: Bird;
  private readonly idleBirds: Container = new Container();
  private readonly homeBird: Bird;
  private readonly homeBirdGhost: Bird;
  private readonly scoreText: Text = new Text({
    text: '0',
    style: {
      fontFamily: 'Arial Black, sans-serif',
      fontSize: 96,
      fill: 0xffffff,
      stroke: {
        color: 0x000000,
        width: 10,
      },
      align: 'center',
    },
  });
  private readonly fpsText: Text = new Text({
    text: 'FPS: 0',
    style: {
      fontFamily: 'Arial Black, sans-serif',
      fontSize: 32,
      fill: 0xffffff,
      stroke: {
        color: 0x000000,
        width: 6,
      },
    },
  });
  private readonly titleText: Text = new Text({
    text: 'Flappy Nerd',
    style: {
      fontFamily: 'Arial Black, sans-serif',
      fontSize: 120,
      fill: 0xffffff,
      stroke: {
        color: 0x000000,
        width: 14,
      },
      align: 'center',
    },
  });
  private readonly debugGraphics: Graphics = new Graphics();
  private readonly cloudLayer: TilingSprite;
  private readonly frontGround: TilingSprite;
  private readonly treeContainer: Container = new Container();
  private readonly trees: TreeInstance[] = [];
  private readonly pipeTextures: PipeTextures;
  private readonly treeTexture: Texture;

  private birdWorldX = BIRD_X;
  private birdY = BIRD_START_Y;
  private birdVelocity = 0;
  private started = false;
  private alive = true;
  private score = 0;
  private framesPassed = 0;
  private scrollDistance = 0;
  private accumulatedFrames = 0;
  private fpsTimer = 0;

  private homeBirdX = 0;
  private homeBirdY = BIRD_START_Y;
  private homeBirdVelocity = -HOME_BIRD_VERTICAL_SPEED_PER_TICK;

  constructor(world: Container, textures: GameTextures) {
    this.world = world;
    this.bird = new Bird(textures.bird);
    this.homeBird = new Bird(textures.bird);
    this.homeBirdGhost = new Bird(textures.bird);
    this.pipeTextures = textures.pipe;
    this.treeTexture = textures.tree;
    this.world.addChild(this.playfield);

    this.cloudLayer = new TilingSprite({
      texture: textures.cloud,
      width: LOGICAL_WIDTH + 400,
      height: 90,
    });
    this.cloudLayer.position.set(0, CLOUD_BASE_Y);
    this.playfield.addChild(this.cloudLayer);

    this.playfield.addChild(this.treeContainer);
    this.createTrees();

    this.playfield.addChild(this.pipeContainer);

    this.bird.position.set(BIRD_X, this.birdY);
    this.bird.visible = false;
    this.playfield.addChild(this.bird);

    this.frontGround = new TilingSprite({
      texture: textures.ground,
      width: LOGICAL_WIDTH + 400,
      height: textures.ground.height,
    });
    this.frontGround.y = 730;
    this.frontGround.x = GROUND_BASE_X;
    this.playfield.addChild(this.frontGround);

    this.idleBirds.addChild(this.homeBird, this.homeBirdGhost);
    this.playfield.addChild(this.idleBirds);

    this.scoreText.anchor.set(0.5, 0.5);
    this.scoreText.position.set(LOGICAL_WIDTH / 2, 100);
    this.world.addChild(this.scoreText);

    this.fpsText.anchor.set(1, 0);
    this.fpsText.position.set(LOGICAL_WIDTH - 12, 16);
    this.world.addChild(this.fpsText);

    this.titleText.anchor.set(0.5, 0.5);
    this.titleText.position.set(LOGICAL_WIDTH / 2, 150);
    this.world.addChild(this.titleText);

    this.createPipes();
    if (debugEnabled) {
      this.playfield.addChild(this.debugGraphics);
    }
    this.reset();
  }

  private createTrees(): void {
    for (let i = 0; i < TREE_COUNT; i += 1) {
      const sprite = new Sprite(this.treeTexture);
      sprite.pivot.set(TREE_TEXTURE_ORIGIN_X, TREE_TEXTURE_ORIGIN_Y);
      const baseX = FIRST_PIPE_X + i * PIPE_SPACING;
      const height = 300 + Math.random() * 300;
      sprite.x = baseX;
      sprite.y = height;
      this.treeContainer.addChild(sprite);
      this.trees.push({ baseX, initialBase: baseX, sprite, height });
    }
  }

  private createPipes(): void {
    const pipeCount = 6;
    for (let i = 0; i < pipeCount; i += 1) {
      const pipe = new PipePair(this.pipeTextures);
      this.pipeContainer.addChild(pipe.container);
      pipe.setQuestion(this.generateQuestion());
      this.pipes.push(pipe);
    }
  }
  private resetPipes(): void {
    let x = FIRST_PIPE_X;
    for (const pipe of this.pipes) {
      const shift = Math.round(Math.random() * PIPE_SHIFT_RANGE * 2) - PIPE_SHIFT_RANGE;
      pipe.applyShift(shift);
      pipe.setX(x);
      pipe.setQuestion(this.generateQuestion());
      // reset pipe state
      x += PIPE_SPACING;
    }
  }

  public reset(): void {
    this.birdWorldX = BIRD_X;
    this.birdY = BIRD_START_Y;
    this.birdVelocity = 0;
    this.started = false;
    this.alive = true;
    this.score = 0;
    this.framesPassed = 0;
    this.scrollDistance = 0;
    this.scoreText.text = '0';
    this.bird.visible = false;
    this.idleBirds.visible = true;
    this.titleText.visible = true;
    this.homeBirdX = 0;
    this.homeBirdY = BIRD_START_Y;
    this.homeBirdVelocity = -HOME_BIRD_VERTICAL_SPEED_PER_TICK;
    for (const tree of this.trees) {
      tree.baseX = tree.initialBase;
      tree.height = 300 + Math.random() * 300;
      tree.sprite.y = tree.height;
      tree.sprite.x = tree.baseX;
    }
    this.homeBird.position.set(this.homeBirdX, this.homeBirdY);
    this.homeBirdGhost.position.set(this.homeBirdX - LOGICAL_WIDTH, this.homeBirdY);
    this.resetPipes();
    this.syncSprites();
    this.updateParallax();
  }

  public flap(): void {
    if (!this.started) {
      this.started = true;
      this.bird.visible = true;
      this.idleBirds.visible = false;
    }

    if (!this.alive) {
      this.reset();
      this.started = true;
      this.bird.visible = true;
      this.idleBirds.visible = false;
    }

    if (this.birdY > 50) {
      this.birdVelocity = FLAP_IMPULSE;
    }
  }

  public update(dt: number): void {
    const step = dt * ORIGINAL_TICKS_PER_SECOND;

    if (!this.started) {
      this.updateIdleBirds(step);
      this.updateParallax();
      return;
    }

    this.birdVelocity += GRAVITY_PER_TICK * step;
    this.birdY += this.birdVelocity * step;

    if (this.alive) {
      this.framesPassed += step;
      this.birdWorldX += PIPE_SPEED_PER_TICK * step;
    }

    if (this.birdY > BIRD_DEATH_Y && this.alive) {
      this.kill();
    }

    this.scrollDistance = this.birdWorldX - BIRD_X;

    if (this.alive) {
      this.recyclePipes();
      this.checkCollisions();
      this.updateScore();
    } else if (this.birdY > BIRD_DEATH_Y) {
      this.birdY = BIRD_DEATH_Y;
      this.birdVelocity = 0;
    }

    this.updateParallax();
  }

  private updateIdleBirds(step: number): void {
    this.homeBirdX += HOME_BIRD_SPEED_PER_TICK * step;
    if (this.homeBirdX > LOGICAL_WIDTH) {
      this.homeBirdX -= LOGICAL_WIDTH;
    }

    this.homeBirdY += this.homeBirdVelocity * step;
    if (this.homeBirdY < 260) {
      this.homeBirdY = 260;
      this.homeBirdVelocity = HOME_BIRD_VERTICAL_SPEED_PER_TICK;
    } else if (this.homeBirdY > 360) {
      this.homeBirdY = 360;
      this.homeBirdVelocity = -HOME_BIRD_VERTICAL_SPEED_PER_TICK;
    }

    this.homeBird.position.set(this.homeBirdX, this.homeBirdY);
    this.homeBirdGhost.position.set(this.homeBirdX - LOGICAL_WIDTH, this.homeBirdY);

    const descending = this.homeBirdVelocity > 0;
    this.homeBird.rotation = 0;
    this.homeBird.setWing(descending);
    this.homeBirdGhost.rotation = 0;
    this.homeBirdGhost.setWing(descending);
  }

  private recyclePipes(): void {
    const first = this.pipes[0];
    const screenRight = first.getWorldX() - this.scrollDistance + PIPE_WIDTH;
    if (screenRight < -300) {
      const last = this.pipes[this.pipes.length - 1];
      const shift = Math.round(Math.random() * PIPE_SHIFT_RANGE * 2) - PIPE_SHIFT_RANGE;
      first.applyShift(shift);
      first.setX(last.getWorldX() + PIPE_SPACING);
      first.setQuestion(this.generateQuestion());
      this.pipes.push(this.pipes.shift()!);
    }
  }

  private updateScore(): void {
    const computed = Math.max(
      0,
      Math.floor((this.birdWorldX - FIRST_PIPE_X + PIPE_SPACING) / PIPE_SPACING),
    );
    if (computed !== this.score) {
      this.score = computed;
      this.scoreText.text = `${this.score}`;
    }
  }

  private checkCollisions(): void {
    if (!this.alive) {
      return;
    }

    const birdBounds: RectBounds = {
      x: this.birdWorldX - BIRD_WIDTH / 2,
      y: this.birdY - BIRD_HEIGHT / 2,
      width: BIRD_WIDTH,
      height: BIRD_HEIGHT,
    };

    for (const pipe of this.pipes) {
      if (
        intersects(birdBounds, pipe.getTopBounds()) ||
        intersects(birdBounds, pipe.getBottomBounds()) ||
        intersects(birdBounds, pipe.getMiddleBounds()) ||
        intersects(birdBounds, pipe.getWrongBounds())
      ) {
        this.kill();
        return;
      }
    }
  }

  private generateQuestion(): PipeQuestion {
    const num1 = Math.floor(Math.random() * 9) + 1;
    const num2 = Math.floor(Math.random() * 9) + 1;
    const correct = num1 + num2;
    let wrong = correct;
    while (wrong === correct || wrong < 2 || wrong > 18) {
      wrong = Math.floor(Math.random() * 17) + 2;
    }
    const correctIsBottom = Math.random() < 0.5;
    return {
      prompt: `${num1}+${num2}`,
      correctAnswer: `${correct}`,
      wrongAnswer: `${wrong}`,
      correctIsBottom,
    };
  }

  private kill(): void {
    if (this.alive) {
      this.alive = false;
    }
  }

  public syncSprites(): void {
    this.playfield.x = -this.scrollDistance;

    this.bird.position.set(this.birdWorldX, this.birdY);
    const velocityPerTick = this.birdVelocity;
    this.bird.rotation = Math.max(-0.6, Math.min(0.6, velocityPerTick * 0.03));
    this.bird.setWing(velocityPerTick > 0);

    this.scoreText.visible = this.started;

    this.titleText.y = 150 - this.framesPassed * 25;
    if (this.titleText.y < -200) {
      this.titleText.visible = false;
    }

    if (debugEnabled) {
      this.debugGraphics.clear();
      this.debugGraphics.rect(
        this.birdWorldX - BIRD_WIDTH / 2,
        this.birdY - BIRD_HEIGHT / 2,
        BIRD_WIDTH,
        BIRD_HEIGHT,
      )
        .stroke({ width: 2, color: 0xff0000, alpha: 0.8 });
      for (const pipe of this.pipes) {
        const top = pipe.getTopBounds();
        const middle = pipe.getMiddleBounds();
        const bottom = pipe.getBottomBounds();
        const wrong = pipe.getWrongBounds();
        const right = pipe.getRightBounds();

        this.debugGraphics.rect(top.x, top.y, top.width, top.height)
          .stroke({ width: 2, color: 0x0000ff, alpha: 0.7 });
        this.debugGraphics.rect(bottom.x, bottom.y, bottom.width, bottom.height)
          .stroke({ width: 2, color: 0x0000ff, alpha: 0.7 });
        this.debugGraphics.rect(middle.x, middle.y, middle.width, middle.height)
          .stroke({ width: 2, color: 0x0000ff, alpha: 0.7 });

        this.debugGraphics.rect(wrong.x, wrong.y, wrong.width, wrong.height)
          .stroke({ width: 2, color: 0xff0000, alpha: 0.5 });

        this.debugGraphics.rect(right.x, right.y, right.width, right.height)
          .stroke({ width: 2, color: 0x00ff00, alpha: 0.5 });
      }
    }
  }

  private updateParallax(): void {
    const scroll = this.scrollDistance;

    this.cloudLayer.x = scroll;
    this.cloudLayer.tilePosition.x = -scroll * CLOUD_SCROLL_FACTOR;

    this.frontGround.x = scroll + GROUND_BASE_X;
    this.frontGround.tilePosition.x = -scroll;

    const loopDistance = PIPE_SPACING * TREE_COUNT;
    for (const tree of this.trees) {
      let worldX = tree.baseX + scroll * 0.2;
      let screenX = worldX - scroll;
      while (screenX < -250) {
        tree.baseX += loopDistance;
        tree.height = 300 + Math.random() * 300;
        tree.sprite.y = tree.height;
        worldX = tree.baseX + scroll * 0.2;
        screenX = worldX - scroll;
      }
      tree.sprite.x = worldX;
    }
  }

  public updateFpsCounter(realDt: number): void {
    this.accumulatedFrames += 1;
    this.fpsTimer += realDt;
    if (this.fpsTimer >= 1) {
      const fps = Math.round(this.accumulatedFrames / this.fpsTimer);
      this.fpsText.text = `FPS: ${fps}`;
      this.fpsTimer = 0;
      this.accumulatedFrames = 0;
    }
  }
}

class GameInput {
  constructor(private readonly onFlap: () => void) {}

  public initialize(canvas: HTMLCanvasElement, button: HTMLButtonElement): void {
    window.addEventListener('keydown', (event) => {
      if (event.code === 'Space') {
        event.preventDefault();
        this.onFlap();
      }
    });

    canvas.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.onFlap();
    });

    button.addEventListener('click', () => {
      this.onFlap();
    });

    canvas.addEventListener('touchstart', (event) => {
      event.preventDefault();
      this.onFlap();
    });
  }

  public flap(): void {
    this.onFlap();
  }
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const button = document.getElementById('flap-button') as HTMLButtonElement;
  const container = document.getElementById('game-container') as HTMLElement;

  const app = new Application();
  await app.init({
    canvas,
    preference: ['webgpu', 'webgl'],
    backgroundColor: 0x5efeee,
    backgroundAlpha: 1,
    antialias: false,
    resolution: Math.min(window.devicePixelRatio, 2),
    autoDensity: true,
    resizeTo: container,
    autoStart: false,
    powerPreference: 'high-performance',
    webgpu: {
      powerPreference: 'high-performance',
    },
    webgl: {
      powerPreference: 'high-performance',
    },
    eventMode: 'none',
    eventFeatures: {
      move: false,
      globalMove: false,
      click: false,
      wheel: false,
    },
    gcActive: true,
    gcMaxUnusedTime: 120_000,
    gcFrequency: 60_000,
  });

  const world = new Container();
  app.stage.addChild(world);

  const gameTextures = createGameTextures(app.renderer);
  const game = new Game(world, gameTextures);
  const gameInput = new GameInput(() => game.flap());
  gameInput.initialize(canvas, button);

  window.gameInput = gameInput;
  window.triggerJump = () => gameInput.flap();

  const resize = () => {
    const renderer = app.renderer;
    const viewWidth = renderer.canvas.width / renderer.resolution;
    const viewHeight = renderer.canvas.height / renderer.resolution;
    const scale = Math.min(viewWidth / LOGICAL_WIDTH, viewHeight / LOGICAL_HEIGHT);
    world.scale.set(scale);
    world.position.set(
      (viewWidth - LOGICAL_WIDTH * scale) / 2,
      (viewHeight - LOGICAL_HEIGHT * scale) / 2,
    );
  };

  resize();
  app.renderer.on('resize', resize);

  if (uncappedRender) {
    app.ticker.maxFPS = 0;
  }

  app.ticker.add(
    (ticker) => {
      const rawDeltaSeconds = ticker.elapsedMS / 1000;
      const dt = Math.min(rawDeltaSeconds, MAX_FRAME_DELTA);
      game.update(dt);
      game.syncSprites();
      game.updateFpsCounter(rawDeltaSeconds);
    },
    undefined,
    UPDATE_PRIORITY.HIGH,
  );

  app.start();
}

bootstrap();

declare global {
  interface Window {
    triggerJump: () => void;
    gameInput?: GameInput;
  }
}
