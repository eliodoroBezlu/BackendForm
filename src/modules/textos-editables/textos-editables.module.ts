import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  TextoEditable,
  TextoEditableSchema,
} from './schemas/texto-editable.schema';
import { TextosEditablesController } from './textos-editables.controller';
import { TextosEditablesService } from './textos-editables.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TextoEditable.name, schema: TextoEditableSchema },
    ]),
  ],
  controllers: [TextosEditablesController],
  providers: [TextosEditablesService],
})
export class TextosEditablesModule {}
